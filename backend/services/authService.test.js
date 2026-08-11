import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  assertProductionAuthenticationConfiguration,
  authenticateStaff,
  createLoginThrottle,
  createPasswordHash,
  issueAccessToken,
  validateAuthenticationConfiguration,
  verifyAccessToken,
  normalizeStaffRole,
} from "./authService.js";

const identityDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "ruralcare-identity-"));
process.env.RURALCARE_IDENTITY_DATA_FILE = path.join(identityDirectory, "identity.json");
test.after(async () => fs.rm(identityDirectory, { recursive: true, force: true }));

const TEST_PASSWORD = ["test", "password"].join("-");
process.env.RURALCARE_AUTH_SECRET = "x".repeat(32);
process.env.RURALCARE_AUTH_USERS_JSON = JSON.stringify([
  { username: "nurse", displayName: "Test Nurse", role: "nurse", hospitalId: "demo-hospital", staffId: "nurse-1", password: TEST_PASSWORD },
  { username: "doctor", displayName: "Test Doctor", role: "doctor", hospitalId: "demo-hospital", staffId: "doctor-1", password: TEST_PASSWORD },
  { username: "admin", displayName: "Test Admin", role: "hospital_admin", hospitalId: "demo-hospital", staffId: "admin-1", password: TEST_PASSWORD },
]);

test("development authentication accepts every canonical Phase 4A role", () => {
  for (const [username, role] of [["nurse", "nurse"], ["doctor", "doctor"], ["admin", "hospital-admin"]]) {
    const user = authenticateStaff(username, TEST_PASSWORD);
    assert.equal(user.role, role);
    assert.equal(user.hospitalId, "demo-hospital");
    assert.ok(user.staffId);
    assert.equal(typeof user.displayName, "string");
    assert.deepEqual(Object.keys(user).sort(), ["displayName", "hospitalId", "role", "staffId", "username"]);
  }
  assert.equal(authenticateStaff("nurse", "wrong"), null);
});

test("legacy hospital administrator spellings normalize to the established canonical role", () => {
  assert.equal(normalizeStaffRole("hospital-admin"), "hospital-admin");
  assert.equal(normalizeStaffRole("hospital administrator"), "hospital-admin");
  assert.equal(normalizeStaffRole("hospital_admin"), "hospital-admin");
});

test("signed access tokens reject malformed, tampered and expired values", () => {
  const user = authenticateStaff("nurse", TEST_PASSWORD);
  const token = issueAccessToken(user, { now: 1_000_000 });
  assert.deepEqual(verifyAccessToken(token, { now: 1_001_000 }), user);
  assert.equal(verifyAccessToken("malformed", { now: 1_001_000 }), null);
  assert.equal(verifyAccessToken(`${token}x`, { now: 1_001_000 }), null);
  assert.equal(verifyAccessToken(token, { now: 1_000_000 + 9 * 60 * 60 * 1000 }), null);
});

test("scrypt credentials enforce fixed salt, key and password resource bounds", () => {
  assert.match(createPasswordHash("safe-password", "ab".repeat(16)), /^scrypt\$[a-f0-9]{32}\$[a-f0-9]{64}$/);
  assert.throws(() => createPasswordHash("safe-password", "ab"), /salt/i);
  assert.throws(() => createPasswordHash("x".repeat(1025), "ab".repeat(16)), /maximum/i);
  const previousNodeEnv = process.env.NODE_ENV;
  const previousUsers = process.env.RURALCARE_AUTH_USERS_JSON;
  process.env.NODE_ENV = "production";
  process.env.RURALCARE_AUTH_USERS_JSON = JSON.stringify([{ username: "n", displayName: "N", role: "nurse", hospitalId: "h", staffId: "s", passwordHash: `scrypt$${"ab".repeat(1000)}$${"cd".repeat(32)}` }]);
  assert.equal(validateAuthenticationConfiguration().valid, false);
  if (previousNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previousNodeEnv;
  process.env.RURALCARE_AUTH_USERS_JSON = previousUsers;
});

test("production startup validation fails closed without exposing configured values", () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousSecret = process.env.RURALCARE_AUTH_SECRET;
  const previousUsers = process.env.RURALCARE_AUTH_USERS_JSON;
  process.env.NODE_ENV = "production";
  process.env.RURALCARE_AUTH_SECRET = "short";
  process.env.RURALCARE_AUTH_USERS_JSON = "not-json";
  assert.throws(() => assertProductionAuthenticationConfiguration(), (error) => {
    assert.match(error.message, /configuration invalid/i);
    assert.doesNotMatch(error.message, /short|not-json/);
    return true;
  });
  if (previousNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previousNodeEnv;
  process.env.RURALCARE_AUTH_SECRET = previousSecret;
  process.env.RURALCARE_AUTH_USERS_JSON = previousUsers;
});

test("production configuration rejects duplicate and noncanonical identities", () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousUsers = process.env.RURALCARE_AUTH_USERS_JSON;
  process.env.NODE_ENV = "production";
  const hash = createPasswordHash("safe-password", "ab".repeat(16));
  process.env.RURALCARE_AUTH_USERS_JSON = JSON.stringify([
    { username: "same", displayName: "One", role: "nurse", hospitalId: "hospital", staffId: "staff", passwordHash: hash },
    { username: "same", displayName: "Two", role: "invented", hospitalId: "hospital", staffId: "staff", passwordHash: hash },
  ]);
  const validation = validateAuthenticationConfiguration();
  assert.equal(validation.valid, false);
  assert.ok(validation.errors.some((error) => /unique/.test(error)));
  assert.ok(validation.errors.some((error) => /canonical/.test(error)));
  if (previousNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previousNodeEnv;
  process.env.RURALCARE_AUTH_USERS_JSON = previousUsers;
});

test("login throttle bounds attempts, expiry, reset and map size", () => {
  let clock = 1000;
  const throttle = createLoginThrottle({ maxAttempts: 2, windowMs: 100, maxEntries: 2, now: () => clock });
  throttle.failure("User", "one"); throttle.failure("user", "one");
  assert.equal(throttle.check("USER", "one").allowed, false);
  throttle.success("user", "one");
  assert.equal(throttle.check("user", "one").allowed, true);
  throttle.failure("a", "one"); throttle.failure("b", "two"); throttle.failure("c", "three");
  assert.equal(throttle.size(), 2);
  clock += 101;
  assert.equal(throttle.size(), 0);
});
