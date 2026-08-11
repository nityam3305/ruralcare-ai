import crypto from "node:crypto";

export const STAFF_ROLES = Object.freeze({
  NURSE: "nurse",
  DOCTOR: "doctor",
  HOSPITAL_ADMIN: "hospital_admin",
});

const TOKEN_TTL_SECONDS = 8 * 60 * 60;
const PASSWORD_MAX_BYTES = 1024;
const SALT_HEX_LENGTH = 32;
const DERIVED_KEY_BYTES = 32;
const IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const SCRYPT_OPTIONS = Object.freeze({ N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

function boundedPassword(value) {
  const password = String(value ?? "");
  return Buffer.byteLength(password, "utf8") <= PASSWORD_MAX_BYTES ? password : null;
}

function parsePasswordHash(value) {
  const match = /^scrypt\$([a-fA-F0-9]{32})\$([a-fA-F0-9]{64})$/.exec(clean(value));
  return match ? { salt: match[1].toLowerCase(), expectedHex: match[2].toLowerCase() } : null;
}

function passwordHash(password, salt) {
  // Cost parameters are fixed here and never accepted from stored credential input.
  return crypto.scryptSync(password, salt, DERIVED_KEY_BYTES, SCRYPT_OPTIONS).toString("hex");
}

function parseUsersSource() {
  const source = clean(process.env.RURALCARE_AUTH_USERS_JSON);
  if (!source) return { users: [], error: "Authentication users are not configured." };
  try {
    const parsed = JSON.parse(source);
    return Array.isArray(parsed) ? { users: parsed, error: null } : { users: [], error: "Authentication users must be a JSON array." };
  } catch {
    return { users: [], error: "Authentication users contain invalid JSON." };
  }
}

function configuredUsers() {
  return parseUsersSource().users;
}

function signingSecret() {
  return clean(process.env.RURALCARE_AUTH_SECRET);
}

function validSecret() {
  return Buffer.byteLength(signingSecret(), "utf8") >= 32;
}

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

export function publicStaffIdentity(user) {
  const source = user && typeof user === "object" ? user : {};
  return {
    username: clean(source.username).toLowerCase(),
    displayName: clean(source.displayName),
    role: clean(source.role),
    hospitalId: clean(source.hospitalId),
    staffId: clean(source.staffId),
  };
}

function validIdentity(user) {
  const safe = publicStaffIdentity(user);
  return IDENTIFIER_PATTERN.test(safe.username) && safe.displayName.length > 0 && safe.displayName.length <= 160 &&
    IDENTIFIER_PATTERN.test(safe.hospitalId) && IDENTIFIER_PATTERN.test(safe.staffId) &&
    Object.values(STAFF_ROLES).includes(safe.role);
}

function validCredential(user) {
  if (!validIdentity(user)) return false;
  if (process.env.NODE_ENV !== "production" && typeof user.password === "string") {
    return boundedPassword(user.password) !== null && Buffer.byteLength(user.password, "utf8") > 0;
  }
  return Boolean(parsePasswordHash(user.passwordHash));
}

function verifyPassword(password, user) {
  const bounded = boundedPassword(password);
  if (bounded === null) return false;
  if (typeof user.password === "string" && process.env.NODE_ENV !== "production") {
    const expected = Buffer.from(user.password);
    const actual = Buffer.from(bounded);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  }
  const parsed = parsePasswordHash(user.passwordHash);
  if (!parsed) return false;
  try {
    const expected = Buffer.from(parsed.expectedHex, "hex");
    const actual = Buffer.from(passwordHash(bounded, parsed.salt), "hex");
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function validateAuthenticationConfiguration({ requireProductionCredentials = process.env.NODE_ENV === "production" } = {}) {
  const errors = [];
  if (!validSecret()) errors.push("Authentication signing secret must be at least 32 bytes.");
  const parsed = parseUsersSource();
  if (parsed.error) errors.push(parsed.error);
  if (parsed.users.length === 0) errors.push("At least one authentication user is required.");
  const usernames = new Set();
  const staffIds = new Set();
  for (const candidate of parsed.users) {
    const user = publicStaffIdentity(candidate);
    if (!validIdentity(candidate)) errors.push("Every authentication user must have valid canonical identity fields.");
    if (usernames.has(user.username)) errors.push("Authentication usernames must be unique.");
    if (staffIds.has(user.staffId)) errors.push("Authentication staff IDs must be unique.");
    usernames.add(user.username);
    staffIds.add(user.staffId);
    if (requireProductionCredentials && !parsePasswordHash(candidate?.passwordHash)) {
      errors.push("Every production authentication user must have a valid scrypt password hash.");
    } else if (!requireProductionCredentials && !validCredential(candidate)) {
      errors.push("Every authentication user must have a valid credential.");
    }
  }
  return { valid: errors.length === 0, errors: [...new Set(errors)] };
}

export function assertProductionAuthenticationConfiguration() {
  if (process.env.NODE_ENV !== "production") return;
  const validation = validateAuthenticationConfiguration({ requireProductionCredentials: true });
  if (!validation.valid) throw new Error(`Authentication configuration invalid: ${validation.errors.join(" ")}`);
}

export function authenticationConfigured() {
  return validateAuthenticationConfiguration({ requireProductionCredentials: process.env.NODE_ENV === "production" }).valid;
}

export function authenticateStaff(username, password) {
  const normalized = clean(username).toLowerCase();
  const user = configuredUsers().find((candidate) => clean(candidate.username).toLowerCase() === normalized && validCredential(candidate));
  return user && verifyPassword(password, user) ? publicStaffIdentity(user) : null;
}

export function issueAccessToken(user, { now = Date.now() } = {}) {
  const secret = signingSecret();
  if (!validSecret() || !validIdentity(user)) throw new Error("Authentication is not configured.");
  const header = encode({ alg: "HS256", typ: "JWT" });
  const payload = encode({ ...publicStaffIdentity(user), iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + TOKEN_TTL_SECONDS });
  const signature = crypto.createHmac("sha256", secret).update(`${header}.${payload}`).digest("base64url");
  return `${header}.${payload}.${signature}`;
}

export function verifyAccessToken(token, { now = Date.now() } = {}) {
  const secret = signingSecret();
  const [header, payload, signature] = clean(token).split(".");
  if (!validSecret() || !header || !payload || !signature) return null;
  const expected = crypto.createHmac("sha256", secret).update(`${header}.${payload}`).digest();
  let actual;
  try { actual = Buffer.from(signature, "base64url"); } catch { return null; }
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!validIdentity(parsed) || !Number.isFinite(parsed.exp) || parsed.exp <= Math.floor(now / 1000)) return null;
    return publicStaffIdentity(parsed);
  } catch { return null; }
}

export function createPasswordHash(password, salt = crypto.randomBytes(16).toString("hex")) {
  const bounded = boundedPassword(password);
  if (bounded === null) throw new Error("Password exceeds the maximum supported length.");
  if (!new RegExp(`^[a-fA-F0-9]{${SALT_HEX_LENGTH}}$`).test(salt)) throw new Error("Password salt must be exactly 16 bytes of hexadecimal data.");
  return `scrypt$${salt.toLowerCase()}$${passwordHash(bounded, salt.toLowerCase())}`;
}

export function createLoginThrottle({ maxAttempts = 5, windowMs = 15 * 60 * 1000, maxEntries = 1000, now = () => Date.now() } = {}) {
  const entries = new Map();
  const prune = (time) => {
    for (const [key, value] of entries) if (value.expiresAt <= time) entries.delete(key);
  };
  const keyFor = (username, address) => `${clean(username).toLowerCase()}|${clean(address) || "unknown"}`;
  const evict = () => {
    while (entries.size >= maxEntries) entries.delete(entries.keys().next().value);
  };
  return {
    check(username, address) {
      const time = now(); prune(time);
      const entry = entries.get(keyFor(username, address));
      return { allowed: !entry || entry.attempts < maxAttempts, retryAfterMs: entry ? Math.max(0, entry.expiresAt - time) : 0 };
    },
    failure(username, address) {
      const time = now(); prune(time);
      const key = keyFor(username, address);
      const existing = entries.get(key);
      if (!existing) evict();
      entries.set(key, { attempts: (existing?.attempts || 0) + 1, expiresAt: existing?.expiresAt || time + windowMs });
    },
    success(username, address) { entries.delete(keyFor(username, address)); },
    size() { prune(now()); return entries.size; },
  };
}

export const loginThrottle = createLoginThrottle();
