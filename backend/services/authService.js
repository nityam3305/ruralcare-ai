import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const STAFF_ROLES = Object.freeze({
  NURSE: "nurse",
  DOCTOR: "doctor",
  HOSPITAL_ADMIN: "hospital-admin",
});

const TOKEN_TTL_SECONDS = 8 * 60 * 60;
const PASSWORD_MAX_BYTES = 1024;
const SALT_HEX_LENGTH = 32;
const DERIVED_KEY_BYTES = 32;
const IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const SCRYPT_OPTIONS = Object.freeze({ N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
const currentDirectory = path.dirname(fileURLToPath(import.meta.url));

function identityDataFile() {
  return clean(process.env.RURALCARE_IDENTITY_DATA_FILE) || path.resolve(currentDirectory, "../data/identity.json");
}

function emptyIdentityState() {
  return { version: 1, hospitals: [], staff: [], statusOverrides: [], auditEvents: [] };
}

function readIdentityState() {
  try {
    if (!fs.existsSync(identityDataFile())) return emptyIdentityState();
    const parsed = JSON.parse(fs.readFileSync(identityDataFile(), "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? { ...emptyIdentityState(), ...parsed }
      : emptyIdentityState();
  } catch {
    return emptyIdentityState();
  }
}

function writeIdentityState(state) {
  const file = identityDataFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(state, null, 2), { encoding: "utf8", mode: 0o600 });
  fs.renameSync(temporary, file);
}

export function normalizeStaffRole(value) {
  const role = clean(value).toLowerCase().replace(/[ -]+/g, "_");
  return role === "hospital_admin" || role === "hospital_administrator" ? STAFF_ROLES.HOSPITAL_ADMIN : role;
}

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
  const state = readIdentityState();
  const overrides = new Map(state.statusOverrides.map((item) => [clean(item.username).toLowerCase(), item.active !== false]));
  const combined = [...parseUsersSource().users, ...state.staff];
  const byUsername = new Map();
  for (const user of combined) {
    const username = clean(user?.username).toLowerCase();
    if (username) byUsername.set(username, { ...user, role: normalizeStaffRole(user.role), active: overrides.has(username) ? overrides.get(username) : user.active !== false });
  }
  return [...byUsername.values()];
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
    role: normalizeStaffRole(source.role),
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
  const user = configuredUsers().find((candidate) => clean(candidate.username).toLowerCase() === normalized && candidate.active !== false && validCredential(candidate));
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
    const identity = publicStaffIdentity(parsed);
    const current = configuredUsers().find((candidate) => {
      const safe = publicStaffIdentity(candidate);
      return candidate.active !== false && safe.username === identity.username && safe.staffId === identity.staffId &&
        safe.hospitalId === identity.hospitalId && safe.role === identity.role;
    });
    return current ? identity : null;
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

function adminStaffProjection(user) {
  return { ...publicStaffIdentity(user), active: user.active !== false, createdAt: user.createdAt || null };
}

function requireAdminHospital(actor) {
  const identity = publicStaffIdentity(actor);
  if (identity.role !== STAFF_ROLES.HOSPITAL_ADMIN || !validIdentity(identity)) throw Object.assign(new Error("Access denied."), { statusCode: 403 });
  return identity;
}

function addAdminAudit(state, actor, action, targetStaffId = null) {
  state.auditEvents = [...state.auditEvents, {
    eventId: crypto.randomUUID(), action, hospitalId: actor.hospitalId,
    actorStaffId: actor.staffId, targetStaffId, createdAt: new Date().toISOString(),
  }].slice(-2000);
}

export function listHospitalStaff(actor) {
  const admin = requireAdminHospital(actor);
  return configuredUsers().filter((user) => publicStaffIdentity(user).hospitalId === admin.hospitalId)
    .map(adminStaffProjection).sort((a, b) => a.displayName.localeCompare(b.displayName));
}

export function createHospitalStaff(actor, input = {}) {
  const admin = requireAdminHospital(actor);
  const username = clean(input.username).toLowerCase();
  const displayName = clean(input.displayName);
  const role = normalizeStaffRole(input.role);
  const password = boundedPassword(input.password);
  if (!IDENTIFIER_PATTERN.test(username) || displayName.length < 1 || displayName.length > 160 ||
      ![STAFF_ROLES.NURSE, STAFF_ROLES.DOCTOR].includes(role) || password === null || Buffer.byteLength(password, "utf8") < 8) {
    throw Object.assign(new Error("Staff account details are invalid."), { statusCode: 400 });
  }
  if (configuredUsers().some((user) => publicStaffIdentity(user).username === username)) {
    throw Object.assign(new Error("Username is already in use."), { statusCode: 409 });
  }
  const state = readIdentityState();
  const user = {
    username, displayName, role, hospitalId: admin.hospitalId,
    staffId: `${role}-${crypto.randomUUID()}`, passwordHash: createPasswordHash(password),
    active: true, createdAt: new Date().toISOString(),
  };
  state.staff.push(user);
  addAdminAudit(state, admin, "staff_created", user.staffId);
  writeIdentityState(state);
  return adminStaffProjection(user);
}

export function setHospitalStaffActive(actor, staffId, active) {
  const admin = requireAdminHospital(actor);
  if (typeof active !== "boolean") throw Object.assign(new Error("Active status must be boolean."), { statusCode: 400 });
  const target = configuredUsers().find((user) => {
    const safe = publicStaffIdentity(user);
    return safe.staffId === clean(staffId) && safe.hospitalId === admin.hospitalId;
  });
  if (!target) throw Object.assign(new Error("Staff account not found."), { statusCode: 404 });
  if (publicStaffIdentity(target).role === STAFF_ROLES.HOSPITAL_ADMIN) {
    throw Object.assign(new Error("Hospital administrator accounts cannot be changed here."), { statusCode: 400 });
  }
  const state = readIdentityState();
  const username = publicStaffIdentity(target).username;
  state.statusOverrides = state.statusOverrides.filter((item) => clean(item.username).toLowerCase() !== username);
  state.statusOverrides.push({ username, active, updatedAt: new Date().toISOString() });
  addAdminAudit(state, admin, active ? "staff_activated" : "staff_deactivated", publicStaffIdentity(target).staffId);
  writeIdentityState(state);
  return { ...adminStaffProjection(target), active };
}

export function getHospitalProfile(actor) {
  const admin = requireAdminHospital(actor);
  const stored = readIdentityState().hospitals.find((hospital) => clean(hospital.hospitalId) === admin.hospitalId);
  return stored || { hospitalId: admin.hospitalId, hospitalName: admin.hospitalId, location: "", contact: "", active: true, createdAt: null };
}

export function updateHospitalProfile(actor, input = {}) {
  const admin = requireAdminHospital(actor);
  const hospitalName = clean(input.hospitalName);
  const location = clean(input.location);
  const contact = clean(input.contact);
  if (!hospitalName || hospitalName.length > 160 || location.length > 240 || contact.length > 160) {
    throw Object.assign(new Error("Hospital profile details are invalid."), { statusCode: 400 });
  }
  const state = readIdentityState();
  const existingIndex = state.hospitals.findIndex((hospital) => clean(hospital.hospitalId) === admin.hospitalId);
  const existing = existingIndex >= 0 ? state.hospitals[existingIndex] : null;
  const profile = { hospitalId: admin.hospitalId, hospitalName, location, contact, active: true, createdAt: existing?.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString() };
  if (existingIndex >= 0) state.hospitals[existingIndex] = profile; else state.hospitals.push(profile);
  addAdminAudit(state, admin, "hospital_profile_updated");
  writeIdentityState(state);
  return profile;
}

export function getHospitalAdministrativeAuditEvents(actor) {
  const admin = requireAdminHospital(actor);
  return readIdentityState().auditEvents
    .filter((event) => clean(event?.hospitalId) === admin.hospitalId)
    .map((event) => ({
      eventId: clean(event.eventId), action: clean(event.action), hospitalId: admin.hospitalId,
      actorStaffId: clean(event.actorStaffId), targetStaffId: clean(event.targetStaffId) || null,
      createdAt: clean(event.createdAt),
    }));
}
