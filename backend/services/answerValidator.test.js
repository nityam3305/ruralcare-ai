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

test("frequency validator canonicalizes complete qualitative expressions before generic normalization", () => {
  for (const text of [
    "ઓછી વાર", "ઓછા વાર", "થોડી વાર", "એકાદ વાર",
    "ocha vaar", "ochi var", "thodi vaar",
  ]) {
    assert.deepEqual(validateFieldAnswer({ field: "frequency", patientText: text }),
      { valid: true, value: "few" }, text);
  }
  for (const text of [
    "બહુ વાર", "ઘણી વાર", "વારંવાર", "ઘણી વખત",
    "bau vaar", "bahu var", "ghana vakhat", "vaaramvaar", "બહુ times",
  ]) {
    assert.deepEqual(validateFieldAnswer({ field: "frequency", patientText: text }),
      { valid: true, value: "many" }, text);
  }
});

test("numeric frequency retains precedence and qualitative words stay field-specific", () => {
  for (const text of ["2", "બે", "બે વાર", "બે વખત"]) {
    assert.deepEqual(validateFieldAnswer({ field: "frequency", patientText: text }),
      { valid: true, value: 2 }, text);
  }
  for (const text of ["બહુ", "ઘણી", "થોડી", "સખત"]) {
    assert.equal(validateFieldAnswer({ field: "frequency", patientText: text }).valid, false, text);
  }
  assert.equal(validateFieldAnswer({ field: "duration", patientText: "બહુ વાર" }).valid, false);
  assert.equal(validateFieldAnswer({ field: "severity", patientText: "બહુ વાર" }).valid, false);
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
