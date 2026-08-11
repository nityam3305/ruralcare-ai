import assert from "node:assert/strict";
import test from "node:test";
import { completedHistoryPath, isCompletedRecord } from "./completedAssessments.js";

test("completed history query bounds limit and encodes plain text", () => {
  assert.equal(completedHistoryPath({ limit: 9999, search: "A [literal] value" }), "/api/completed-assessments?limit=500&search=A+%5Bliteral%5D+value");
  assert.equal(completedHistoryPath({ limit: -2 }), "/api/completed-assessments?limit=1");
});

test("current and legacy completion markers are recognized without accepting active records", () => {
  assert.equal(isCompletedRecord({ workflowStatus: "completed" }), true);
  assert.equal(isCompletedRecord({ doctorReview: { reviewStatus: "completed" } }), true);
  assert.equal(isCompletedRecord({ workflowStatus: "pending" }), false);
});
