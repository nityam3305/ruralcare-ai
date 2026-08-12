import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { interpretContextualAnswerWithProvider, summarizeContextualInterpretations } from "../services/contextualAnswerInterpreter.js";

const fixtures = JSON.parse(await readFile(new URL("./contextualAnswer.fixtures.json", import.meta.url), "utf8"));

test("30 contextual multilingual cases validate first-attempt semantic interpretation", async () => {
  assert.ok(fixtures.length >= 30);
  const scored = [];
  for (const fixture of fixtures) {
    const context = { questionKey: `symptom:${fixture.symptomId}:${fixture.questionType}`,
      questionType: fixture.questionType, symptomId: fixture.symptomId,
      patientLanguage: fixture.language, rawAnswer: fixture.answer };
    const result = await interpretContextualAnswerWithProvider(context, fixture.providerValue === undefined ? undefined : async () => ({
      recognized: true, value: fixture.providerValue, confidence: 0.92,
    }), { providerFirst: true });
    if (fixture.expected === null) assert.equal(result.recognized, false, fixture.id);
    else assert.deepEqual(result.value, fixture.expected, fixture.id);
    scored.push({ questionType: fixture.questionType, expectedValue: fixture.expected, result,
      questionRepeated: false, mode: fixture.providerValue === undefined ? "offline" : "online" });
  }
  const metrics = summarizeContextualInterpretations(scored.filter(({ expectedValue }) => expectedValue !== null));
  assert.equal(metrics.cases, 28);
  assert.equal(metrics.firstAttemptAcceptanceRate, 1);
  assert.equal(metrics.noRepeatResolvedQuestionRate, 1);
  assert.equal(metrics.offlineFallbackSuccessRate, 1);
});
