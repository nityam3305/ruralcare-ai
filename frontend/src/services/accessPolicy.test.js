import assert from "node:assert/strict";
import test from "node:test";
import { canManageStaff, canViewAdminAuditLog, canViewCompletedAssessments, dashboardPathForRole, hasAllowedRole, roleDisplayName, staffDisplayName, welcomePrimaryAction } from "./accessPolicy.js";

test("role policy rejects missing and cross-role access", () => {
  assert.equal(hasAllowedRole(null, ["nurse"]), false);
  assert.equal(hasAllowedRole({ role: "nurse" }, ["doctor"]), false);
  assert.equal(hasAllowedRole({ role: "doctor" }, ["doctor"]), true);
});

test("welcome action signs out visitors in and sends authenticated staff to the dashboard", () => {
  assert.deepEqual(welcomePrimaryAction(false), { label: "Staff Sign In", path: "/login" });
  assert.deepEqual(welcomePrimaryAction(true), { label: "Go to Dashboard", path: "/dashboard" });
  assert.notEqual(welcomePrimaryAction(false).path, "/assessment");
  assert.notEqual(welcomePrimaryAction(true).path, "/assessment");
});

test("staff identity display uses displayName and canonical labels for all roles", () => {
  for (const [role, expected] of [["nurse", "Nurse"], ["doctor", "Doctor"], ["hospital-admin", "Hospital Administrator"]]) {
    assert.equal(staffDisplayName({ username: "private-login", displayName: "Priya Patel", role }), "Priya Patel");
    assert.equal(roleDisplayName(role), expected);
  }
  assert.equal(staffDisplayName({ username: "private-login" }), "Healthcare Worker");
  assert.notEqual(staffDisplayName({ username: "private-login" }), "private-login");
});

test("only supported staff roles receive the dashboard", () => {
  assert.equal(dashboardPathForRole("nurse"), "/dashboard");
  assert.equal(dashboardPathForRole("doctor"), "/dashboard");
  assert.equal(dashboardPathForRole("hospital-admin"), "/dashboard");
  assert.equal(hasAllowedRole({ role: "hospital-admin" }, ["nurse", "doctor"]), false);
  assert.equal(hasAllowedRole({ role: "hospital-admin" }, ["hospital-admin"]), true);
});

test("completed assessment history is visible only to doctors and hospital administrators", () => {
  assert.equal(canViewCompletedAssessments("doctor"), true);
  assert.equal(canViewCompletedAssessments("hospital-admin"), true);
  assert.equal(canViewCompletedAssessments("nurse"), false);
});

test("staff management is visible only to hospital administrators", () => {
  assert.equal(canManageStaff("hospital-admin"), true);
  assert.equal(canManageStaff("doctor"), false);
  assert.equal(canManageStaff("nurse"), false);
});

test("admin audit activity is visible only to hospital administrators", () => {
  assert.equal(canViewAdminAuditLog("hospital-admin"), true);
  assert.equal(canViewAdminAuditLog("doctor"), false);
  assert.equal(canViewAdminAuditLog("nurse"), false);
});
