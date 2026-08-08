import assert from "node:assert/strict";
import test from "node:test";

import { evaluateConversationCompletion } from "./completionEngine.js";

function assessment(overrides = {}) {
  return {
    symptoms: [{ id: "fever", present: true, duration: null, severity: null, attributes: {} }],
    conversation: [],
    ...overrides,
  };
}

test("conversation cannot complete while required fever fields are missing", () => {
  const result = evaluateConversationCompletion(assessment({
    conversation: [
      { role: "assistant", content: "Anything else?", questionKey: "general:additionalSymptoms" },
      { role: "patient", content: "ના" },
    ],
  }));
  assert.equal(result.conversationComplete, false);
  assert.deepEqual(result.missingRequiredFields.map(({ field }) => field), ["duration", "severity"]);
});

test("conversation completes only after fields and additional-symptom denial resolve", () => {
  const result = evaluateConversationCompletion(assessment({
    symptoms: [{ id: "fever", present: true, duration: "2 days", severity: "mild", attributes: {} }],
    conversation: [
      { role: "assistant", content: "Anything else?", questionKey: "general:additionalSymptoms" },
      { role: "patient", content: "ના" },
    ],
  }));
  assert.equal(result.conversationComplete, true);
});
