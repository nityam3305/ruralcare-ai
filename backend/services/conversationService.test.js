import assert from "node:assert/strict";
import test from "node:test";

import { createConversationFallback } from "./conversationService.js";

function fallbackTurn(patientMessage) {
  return createConversationFallback({
    patient: { language: "Gujarati" },
    language: "Gujarati",
    patientMessage,
    conversation: [],
    existingSymptoms: [],
    vitals: {},
  });
}

test("deterministic Gujarati fallback returns stable fever ID and duration question", async () => {
  const result = await fallbackTurn("મને તાવ છે");

  assert.deepEqual(
    result.symptoms.map(({ id, present }) => ({ id, present })),
    [{ id: "fever", present: true }],
  );
  assert.equal(result.questionKey, "symptom:fever:duration");
});

test("deterministic Gujarati fallback preserves per-clause fever and cough assertions", async () => {
  const result = await fallbackTurn("તાવ છે પણ ઉધરસ નથી");
  const assertions = Object.fromEntries(
    result.symptoms.map(({ id, present }) => [id, present]),
  );

  assert.equal(assertions.fever, true);
  assert.equal(assertions.cough, false);
  assert.equal(result.questionKey, "symptom:fever:duration");
});
