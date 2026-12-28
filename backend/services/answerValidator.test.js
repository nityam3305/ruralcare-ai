import assert from "node:assert/strict";
import test from "node:test";

import { analyzeQuestionEcho, validateFieldAnswer } from "./answerValidator.js";

test("a duration or an amount over several days is not guessed as a daily frequency", () => {
  for (const patientText of ["2 days", "2 times in 3 days", "twice in three days", "not 2 times"]) {
    assert.equal(validateFieldAnswer({ field: "frequency", patientText }).valid, false, patientText);
  }
  assert.deepEqual(validateFieldAnswer({ field: "frequency", patientText: "2 times per day" }),
    { valid: true, value: 2 });
});

test("uncertainty about a symptom is not interpreted as denial", () => {
  for (const patientText of ["not sure", "I am not sure if it is still present", "maybe not"]) {
    assert.equal(validateFieldAnswer({ field: "currentStatus", patientText }).valid, false, patientText);
  }
});

test("ordinary conversational answers preserve approximate time and acknowledge yes", () => {
  for (const patientText of ["i dont quite remember but its been like that for a few days", "a few days"]) {
    assert.deepEqual(validateFieldAnswer({ field: "duration", patientText }), { valid: true, value: "a few days" });
  }
  assert.deepEqual(validateFieldAnswer({ field: "duration", patientText: "a week probably" }),
    { valid: true, value: "about 1 week" });
  for (const patientText of ["yeah", "yeahhh", "yep"]) {
    assert.deepEqual(validateFieldAnswer({ field: "suddenOnset", patientText }), { valid: true, value: true });
  }
  assert.equal(validateFieldAnswer({ field: "suddenOnset", patientText: "yeah, maybe not" }).valid, false);
});

test("negated or contrasting severity is not recorded as a definite severity", () => {
  for (const patientText of ["not severe", "no severe pain", "mild but now severe"]) {
    assert.equal(validateFieldAnswer({ field: "severity", patientText }).valid, false, patientText);
  }
  assert.deepEqual(validateFieldAnswer({ field: "severity", patientText: "the pain is severe" }),
    { valid: true, value: "severe" });
});

test("Romanized Gujarati approximate duration ranges resolve on the first answer", () => {
  for (const patientText of ["2-3 divas", "2 3 divas", "be tran divas", "be tran divas thi"]) {
    assert.deepEqual(validateFieldAnswer({ field: "duration", patientText }), { valid: true, value: "2-3 days" }, patientText);
  }
});

test("Romanized Gujarati high-severity variants canonicalize to severe", () => {
  for (const patientText of ["vadhare", "vadhaare", "vadhare che", "bahu vadhare", "bau vadhare"]) {
    assert.deepEqual(validateFieldAnswer({ field: "severity", patientText }), { valid: true, value: "severe" }, patientText);
  }
});

test("contextual numeric frequency accepts language-light counts and ranges", () => {
  for (const [patientText, value] of [["6 vaar", 6], ["roj 6 vaar", 6], ["six times", 6],
    ["4-5 vaar", { type: "range", min: 4, max: 5, unit: "times_per_day" }],
    ["5 thi 6 vaar", { type: "range", min: 5, max: 6, unit: "times_per_day" }]]) {
    assert.deepEqual(validateFieldAnswer({ field: "frequency", patientText }), { valid: true, value }, patientText);
  }
});

test("validated structured contextual values survive scalar answer validation", () => {
  const range = { type: "range", min: 5, max: 6, unit: "times_per_day" };
  assert.deepEqual(validateFieldAnswer({ field: "frequency", patientText: "unseen freeform", modelValue: range }),
    { valid: true, value: range });
});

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

test("contextual boolean fields preserve recognized false values structurally", () => {
  for (const field of ["blood", "currentStatus", "additionalSymptoms"]) {
    assert.deepEqual(validateFieldAnswer({ field, patientText: "no" }),
      { valid: true, value: false }, field);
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
