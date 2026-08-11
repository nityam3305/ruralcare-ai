import assert from "node:assert/strict";
import test from "node:test";
import { requireAuth, requireRoles } from "./authorization.js";
import { authenticateStaff, issueAccessToken } from "../services/authService.js";

const TEST_PASSWORD = ["test", "password"].join("-");
process.env.RURALCARE_AUTH_SECRET = "x".repeat(32);
process.env.RURALCARE_AUTH_USERS_JSON = JSON.stringify([
  { username: "nurse", displayName: "Test Nurse", role: "nurse", hospitalId: "demo-hospital", staffId: "nurse-1", password: TEST_PASSWORD },
]);

function response() {
  return { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; } };
}

test("authentication middleware rejects missing tokens and accepts signed identity", () => {
  const denied = response();
  requireAuth({ headers: {}, get: () => "" }, denied, () => assert.fail("must not continue"));
  assert.equal(denied.statusCode, 401);

  const user = authenticateStaff("nurse", TEST_PASSWORD);
  const req = { headers: {}, get: () => `Bearer ${issueAccessToken(user)}` };
  let continued = false;
  requireAuth(req, response(), () => { continued = true; });
  assert.equal(continued, true);
  assert.deepEqual(req.auth, user);
});

test("role middleware rejects cross-role access", () => {
  const denied = response();
  requireRoles("doctor")({ auth: { role: "nurse" } }, denied, () => assert.fail("must not continue"));
  assert.equal(denied.statusCode, 403);
  let continued = false;
  requireRoles("doctor")({ auth: { role: "doctor" } }, response(), () => { continued = true; });
  assert.equal(continued, true);
});
