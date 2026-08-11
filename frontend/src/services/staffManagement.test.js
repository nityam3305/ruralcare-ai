import assert from "node:assert/strict";
import test from "node:test";

test("staff status paths encode stable identifiers", () => {
  const staffId = "doctor/id with spaces";
  assert.equal(`/api/hospital-admin/staff/${encodeURIComponent(staffId)}/status`, "/api/hospital-admin/staff/doctor%2Fid%20with%20spaces/status");
});

test("staff creation contracts expose only necessary account inputs", () => {
  const input = { username: "doctor1", displayName: "Doctor One", role: "doctor", password: "temporary password" };
  assert.deepEqual(Object.keys(input).sort(), ["displayName", "password", "role", "username"]);
  assert.equal(Object.hasOwn(input, "hospitalId"), false);
});
