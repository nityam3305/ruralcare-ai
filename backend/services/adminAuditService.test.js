import assert from "node:assert/strict";
import test from "node:test";
import { ADMIN_AUDIT_LIMITS, normalizeAdministrativeAuditEvent } from "./adminAuditService.js";

test("legacy administrative events normalize to a safe immutable response shape", () => {
  const event = normalizeAdministrativeAuditEvent({
    id: "legacy-1", timestamp: "2026-01-01T00:00:00.000Z", eventType: "staff_created",
    actor: { userId: "admin-1", displayName: "Admin One" }, subjectId: "nurse-1",
    passwordHash: "must-not-appear", token: "must-not-appear",
  }, [{ staffId: "admin-1", displayName: "Admin One", role: "hospital-admin" }]);
  assert.deepEqual(Object.keys(event).sort(), ["actor", "assessmentId", "eventType", "id", "metadata", "patientId", "subjectId", "subjectType", "summary", "timestamp"]);
  assert.equal(event.eventType, "staff_created");
  assert.doesNotMatch(JSON.stringify(event), /passwordHash|must-not-appear|token/);
});

test("audit limits are bounded for a low-bandwidth administrative view", () => {
  assert.deepEqual(ADMIN_AUDIT_LIMITS, { defaultLimit: 50, maximumLimit: 200, maximumOffset: 100000, maximumFilterLength: 128 });
});
