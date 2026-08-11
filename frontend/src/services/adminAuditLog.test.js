import assert from "node:assert/strict";
import test from "node:test";
import { auditLogPath } from "./adminAuditLog.js";

test("audit log query bounds pagination and encodes literal filters", () => {
  assert.equal(
    auditLogPath({ limit: 9999, offset: -1, search: "A [literal] value", eventType: "staff_created" }),
    "/api/hospital-admin/audit-log?limit=200&offset=0&eventType=staff_created&search=A+%5Bliteral%5D+value"
  );
});
