import assert from "node:assert/strict";
import test from "node:test";

import { analyzeQuestionEcho, validateFieldAnswer } from "./answerValidator.js";

const durationQuestion = {
  role: "assistant",
  content: "તમને તાવ કેટલા દિવસથી છે?",
  questionKey: "symptom:fever:duration",
};

test("echo-only Gujarati question leaves no residual answer", () => {
  const result = analyzeQuestionEcho({ patientMessage: "તમને તાવ કેટલા દિવસથી છે?", conversation: [durationQuestion] });
  assert.equal(result.echoOnly, true);
  assert.equal(result.residualText, "");
});

test("question echo plus a valid duration preserves the answer", () => {
  const result = analyzeQuestionEcho({ patientMessage: "તમે પૂછ્યું કેટલા દિવસથી? બે દિવસથી", conversation: [durationQuestion] });
  assert.equal(result.echoDetected, true);
  assert.equal(validateFieldAnswer({ field: "duration", patientText: result.residualText }).value, "2 days");
});

test("field validators accept supported Gujarati answers", () => {
  const cases = [
    ["duration", "બે દિવસથી", "2 days"],
    ["duration", "ગઈકાલથી", "since yesterday"],
    ["duration", "ત્રણ કલાકથી", "3 hours"],
    ["severity", "થોડો", "mild"],
    ["blood", "ના", false],
    ["frequency", "દિવસમાં બે વાર", 2],
  ];
  for (const [field, patientText, expected] of cases) {
    const result = validateFieldAnswer({ field, patientText });
    assert.equal(result.valid, true, `${field}: ${patientText}`);
    assert.equal(result.value, expected);
  }
});

test("irrelevant Gujarati question is not accepted as duration", () => {
  assert.deepEqual(
    validateFieldAnswer({ field: "duration", patientText: "તમને તાવ કેટલા દિવસથી છે?" }),
    { valid: false, value: null },
  );
});

test("reviewed Gujarati severity સખત canonicalizes to severe", () => {
  assert.deepEqual(
    validateFieldAnswer({ field: "severity", patientText: "સખત" }),
    { valid: true, value: "severe" },
  );
});
