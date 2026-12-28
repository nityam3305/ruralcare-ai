import assert from "node:assert/strict";
import test from "node:test";
import { buildContextualClassificationPrompt, interpretContextualAnswer, interpretContextualAnswerWithProvider, summarizeContextualInterpretations, validateContextualProviderResult } from "./contextualAnswerInterpreter.js";

test("negated or contrasting answers are not guessed when the provider is unavailable", async () => {
  for (const [questionType, rawAnswer] of [["severity", "not severe"], ["severity", "mild but now severe"], ["progression", "not better"]]) {
    const answer = await interpretContextualAnswerWithProvider(
      { questionKey: `symptom:fever:${questionType}`, questionType, rawAnswer },
      async () => { throw new Error("unavailable"); }, { providerFirst: true });
    assert.equal(answer.recognized, false, rawAnswer);
  }
});

test("severity prompt defines a language-independent three-level intensity rubric", () => {
  const prompt = buildContextualClassificationPrompt({ questionType: "severity", symptomId: "fever",
    patientLanguage: "Gujarati", rawAnswer: "synthetic answer" });
  assert.match(prompt, /mild = low intensity/);
  assert.match(prompt, /moderate = intermediate intensity/);
  assert.match(prompt, /severe = high, extreme/);
  assert.match(prompt, /negation and contrast across the whole answer/);
  assert.doesNotMatch(prompt, /ન બહુ હળવું|ન બહુ વધારે/);
  assert.deepEqual(validateContextualProviderResult({ recognized: true, value: "moderate", confidence: 0.9 },
    { questionType: "severity" }), { recognized: true, value: "moderate", confidence: 0.9, interpretationType: "provider" });
});

test("frequency interpretation is numeric and language-light only in frequency context", () => {
  for (const [rawAnswer, value] of [["6", 6], ["6 vaar", 6], ["roj 6 vaar", 6], ["six times", 6],
    ["4-5 vaar", { type: "range", min: 4, max: 5, unit: "times_per_day" }],
    ["5 thi 6 vaar", { type: "range", min: 5, max: 6, unit: "times_per_day" }]]) {
    assert.deepEqual(interpretContextualAnswer({ questionKey: "symptom:diarrhea:frequency", rawAnswer }),
      { recognized: true, value, confidence: 1, interpretationType: "deterministic" });
  }
  assert.equal(interpretContextualAnswer({ questionKey: "symptom:fever:duration", rawAnswer: "6 vaar" }).recognized, false);
});

test("duration, severity, boolean and nonsense answers remain field-specific", () => {
  assert.equal(interpretContextualAnswer({ questionKey: "symptom:fever:duration", rawAnswer: "3 divas thi" }).value, "3 days");
  assert.equal(interpretContextualAnswer({ questionKey: "symptom:fever:severity", rawAnswer: "thodo" }).value, "mild");
  assert.equal(interpretContextualAnswer({ questionKey: "symptom:breathingDifficulty:currentStatus", rawAnswer: "atyare nathi" }).value, false);
  assert.equal(interpretContextualAnswer({ questionKey: "symptom:fever:severity", rawAnswer: "xyzabc" }).recognized, false);
});

test("provider classification remains constrained to independently canonicalizable values", () => {
  const context = { questionKey: "symptom:fever:severity", questionType: "severity", rawAnswer: "unseen wording" };
  assert.equal(validateContextualProviderResult({ recognized: true, value: "severe", confidence: 0.8 }, context).value, "severe");
  assert.equal(validateContextualProviderResult({ recognized: true, value: "diagnosis" }, context).recognized, false);
});

test("provider fallback is bounded and contextual metrics are explicit", async () => {
  let calls = 0;
  const provider = await interpretContextualAnswerWithProvider({
    questionKey: "symptom:fever:severity", questionType: "severity", symptomId: "fever",
    patientLanguage: "Gujarati", rawAnswer: "unseen wording",
  }, async () => { calls += 1; return { recognized: true, value: "severe", confidence: 0.8 }; });
  assert.equal(calls, 1);
  assert.equal(provider.interpretationType, "provider");
  const summary = summarizeContextualInterpretations([
    { questionType: "severity", expectedValue: "severe", result: provider, questionRepeated: false },
    { questionType: "duration", expectedValue: "3 days", mode: "offline",
      result: interpretContextualAnswer({ questionKey: "symptom:fever:duration", rawAnswer: "3 divas" }) },
    { questionType: "frequency", expectedValue: 6, mode: "offline",
      result: interpretContextualAnswer({ questionKey: "symptom:diarrhea:frequency", rawAnswer: "6 vaar" }) },
  ]);
  assert.deepEqual(summary, { cases: 3, firstAttemptAcceptanceRate: 1, numericContextualAnswerAccuracy: 1,
    durationContextualAnswerAccuracy: 1, severityContextualAnswerAccuracy: 1,
    noRepeatResolvedQuestionRate: 1, providerFallbackSuccessRate: 1, offlineFallbackSuccessRate: 1 });
});

test("provider-first freeform interpretation accepts typed semantic output and rejects unsafe output", async () => {
  let calls = 0;
  const context = { questionKey: "symptom:diarrhea:frequency", questionType: "frequency",
    symptomId: "diarrhea", patientLanguage: "Romanized Gujarati", rawAnswer: "roughly half a dozen today" };
  const accepted = await interpretContextualAnswerWithProvider(context, async () => {
    calls += 1;
    return { recognized: true, value: { type: "approximate", value: 6, unit: "times_per_day" }, confidence: 0.92 };
  }, { providerFirst: true });
  assert.equal(calls, 1);
  assert.deepEqual(accepted.value, { type: "approximate", value: 6, unit: "times_per_day" });
  for (const unsafe of [
    { recognized: true, value: "severe", confidence: 0.99, diagnosis: "x" },
    { recognized: true, value: { type: "exact", value: 6, unit: "times_per_day", symptomId: "weakness" }, confidence: 0.99 },
    { recognized: true, value: { type: "exact", value: 6, unit: "times_per_day" }, confidence: 0.3 },
  ]) assert.equal(validateContextualProviderResult(unsafe, context).recognized, false);
});

test("provider failures, timeouts, malformed JSON and low confidence fail safely", async () => {
  const context = { questionKey: "symptom:fever:severity", questionType: "severity",
    symptomId: "fever", patientLanguage: "Gujarati", rawAnswer: "unseen freeform" };
  for (const classify of [
    async () => { throw new Error("unavailable"); },
    async () => new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 1)),
    async () => "not-json",
    async () => ({ recognized: true, value: "severe", confidence: 0.2 }),
  ]) assert.equal((await interpretContextualAnswerWithProvider(context, classify, { providerFirst: true })).recognized, false);
});

test("provider-first semantic interpretation generalizes across contextual question types", async () => {
  const cases = [
    ["severity", "unseen low-intensity paraphrase", "mild"],
    ["severity", "unseen middle-intensity paraphrase", "moderate"],
    ["severity", "unseen high-intensity paraphrase", "severe"],
    ["duration", "unseen vague duration", { type: "vague", value: "uncertain duration" }],
    ["frequency", "unseen approximate frequency", { type: "approximate", value: 7, unit: "times_per_day" }],
    ["blood", "unseen negative response", false],
    ["progression", "unseen improvement description", "improving"],
    ["onset", "unseen onset description", { type: "relative", value: "after waking" }],
    ["currentStatus", "unseen previous-only description", false],
    ["location", "unseen location description", "lower left area"],
  ];
  for (const [questionType, rawAnswer, value] of cases) {
    let calls = 0;
    const interpreted = await interpretContextualAnswerWithProvider({
      questionKey: `symptom:test:${questionType}`, questionType, symptomId: "headache",
      symptomName: "Headache", patientLanguage: "unseen-language",
      assistantQuestion: "A bounded contextual question?", rawAnswer,
    }, async () => { calls += 1; return { recognized: true, value, confidence: 0.91 }; },
    { providerFirst: true });
    assert.equal(calls, 1, questionType);
    assert.equal(interpreted.recognized, true, questionType);
    assert.deepEqual(interpreted.value, value, questionType);
  }
});

test("contextual prompt contains only the active minimal context and constrained schema", () => {
  const prompt = buildContextualClassificationPrompt({
    questionKey: "symptom:headache:severity", questionType: "severity",
    symptomId: "headache", symptomName: "Headache", patientLanguage: "Romanized Gujarati",
    assistantQuestion: "How severe is it?", rawAnswer: "unseen response",
  });
  for (const expected of ["symptom:headache:severity", "Headache", "Romanized Gujarati",
    "How severe is it?", "unseen response", "recognized", "mild", "moderate", "severe"]) {
    assert.match(prompt, new RegExp(expected.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.doesNotMatch(prompt, /conversation history|current vitals|recent messages/i);
});

test("machine translation is supporting context while raw evidence remains explicit", () => {
  const prompt = buildContextualClassificationPrompt({
    questionKey: "symptom:headache:severity", questionType: "severity", symptomId: "headache",
    symptomName: "Headache", patientLanguage: "Romanized Gujarati",
    assistantQuestion: "How severe is it?", rawAnswer: "original free-form answer",
    translatedPatientAnswer: "high intensity",
  });
  assert.match(prompt, /Patient answer: "original free-form answer"/);
  assert.match(prompt, /supporting context only/);
  assert.match(prompt, /"high intensity"/);
  assert.match(prompt, /rawPatientAnswer, active question context, and patientLanguage are authoritative/);
});
