import assert from "node:assert/strict";
import test from "node:test";
import { canApplyConversationResponse, canResumeRoutineQuestions } from "./clinicalInterruptionState.js";

test("aborted and stale conversation responses cannot update clinical state", () => {
  assert.equal(canApplyConversationResponse({ requestGeneration: 1, currentGeneration: 1, aborted: false }), true);
  assert.equal(canApplyConversationResponse({ requestGeneration: 1, currentGeneration: 2, aborted: false }), false);
  assert.equal(canApplyConversationResponse({ requestGeneration: 2, currentGeneration: 2, aborted: true }), false);
});

test("explicit resume remains blocked until all critical rules clear", () => {
  assert.equal(canResumeRoutineQuestions([{ id: "CRITICAL_LOW_OXYGEN" }]), false);
  assert.equal(canResumeRoutineQuestions([]), true);
});
