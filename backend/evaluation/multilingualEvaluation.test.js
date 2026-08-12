import assert from "node:assert/strict";
import test from "node:test";
import { evaluateFixtures, loadMultilingualFixtures, runDeterministicFixture, scoreEvaluationCase, summarizeEvaluation, validateEvaluationFixtures } from "./multilingualEvaluation.js";

test("curated multilingual fixtures are complete, unique, and cover ten language groups", async () => {
  const fixtures = await loadMultilingualFixtures(); const validation = validateEvaluationFixtures(fixtures);
  assert.equal(validation.valid, true, validation.errors.join("\n")); assert.ok(fixtures.length >= 50); assert.ok(new Set(fixtures.map((item) => item.language)).size >= 10);
});

test("fixture validation rejects malformed and duplicate cases", () => {
  const result = validateEvaluationFixtures([{ id: "x", language: "English", utterance: "fever", expected: { findings: [] } }, { id: "x", language: "", utterance: "", expected: {} }]);
  assert.equal(result.valid, false); assert.match(result.errors.join(" "), /unique/); assert.match(result.errors.join(" "), /findings/);
});

test("scoring measures negation, hallucination, vague duration and clarification", () => {
  const fixture = { id: "case", language: "English", utterance: "maybe fever", expected: { findings: [{ id: "fever", present: true, duration: null, uncertain: true }], clarification: true }, forbidden: ["cough"] };
  const score = scoreEvaluationCase(fixture, { findings: [{ id: "fever", present: false, duration: "3 days" }, { id: "cough", present: true }], clarification: false, uncertainty: false, schemaValid: true });
  assert.equal(score.negationAccuracy, 0); assert.equal(score.durationAccuracy, 0); assert.equal(score.clarificationAccuracy, 0); assert.equal(score.hallucinatedFindingCount, 1); assert.ok(score.forbiddenViolationCount > 0);
});

test("contradiction and malformed output are scored without throwing", () => {
  const fixture = { id: "change", language: "English", utterance: "yes", expected: { findings: [{ id: "fever", present: true }], contradiction: true, clarification: false } };
  const malformed = scoreEvaluationCase(fixture, null); assert.equal(malformed.schemaValid, false); assert.equal(malformed.passed, false);
  const correct = scoreEvaluationCase(fixture, { findings: [{ id: "fever", present: true }], contradiction: true, clarification: false, schemaValid: true }); assert.equal(correct.contradictionAccuracy, 1);
});

test("summary reports understandable aggregate rates", () => {
  const summary = summarizeEvaluation([{ language: "English", passed: true, schemaValid: true, hallucinatedFindingCount: 0, forbiddenViolationCount: 0, symptomRecall: 1, symptomPrecision: 1, negationAccuracy: 1, durationAccuracy: 1, severityAccuracy: 1, historicalAccuracy: 1, uncertaintyAccuracy: 1, clarificationAccuracy: 1, contradictionAccuracy: 1, answerAccuracy: 1 }]);
  assert.equal(summary.passRate, 1); assert.equal(summary.schemaPassRate, 1); assert.equal(summary.byLanguage.English.cases, 1);
});

test("provider fallbacks are reported as failures rather than provider quality", () => {
  const fixture = { id: "provider", language: "English", utterance: "fever", expected: { findings: [{ id: "fever", present: true }], clarification: true } };
  const score = scoreEvaluationCase(fixture, { findings: [], schemaValid: false, providerFailed: true });
  const summary = summarizeEvaluation([score]); assert.equal(score.passed, false); assert.equal(summary.providerFailureCount, 1); assert.equal(summary.schemaPassRate, 0);
});

test("offline evaluation uses injected runner and never requires a provider", async () => {
  let calls = 0; const report = await evaluateFixtures([{ id: "safe", language: "English", utterance: "no fever", expected: { findings: [{ id: "fever", present: false }], clarification: false } }], async () => { calls += 1; return { findings: [{ id: "fever", present: false }], clarification: false, schemaValid: true }; });
  assert.equal(calls, 1); assert.equal(report.summary.schemaPassRate, 1);
});

test("focused multilingual normalization preserves clause-local negation and vague duration", async () => {
  const fixtures = await loadMultilingualFixtures();
  const byId = new Map(fixtures.map((fixture) => [fixture.id, fixture]));
  const romanized = runDeterministicFixture(byId.get("rg-02"));
  assert.deepEqual(romanized.findings.map(({ id, present }) => ({ id, present })), [{ id: "fever", present: false }, { id: "weakness", present: true }]);
  const vague = runDeterministicFixture(byId.get("rg-01"));
  assert.equal(vague.findings.find((item) => item.id === "fever")?.duration, null);
  const tamil = runDeterministicFixture(byId.get("ta-02"));
  assert.deepEqual(tamil.findings.map(({ id, present }) => ({ id, present })), [{ id: "vomiting", present: false }, { id: "headache", present: true }]);
});

test("Romanized Gujarati and Hinglish variants keep stable symptom IDs and local negation", async () => {
  const fixtures = await loadMultilingualFixtures(); const byId = new Map(fixtures.map((fixture) => [fixture.id, fixture]));
  assert.deepEqual(runDeterministicFixture(byId.get("rg-22")).findings.map(({ id, present }) => ({ id, present })), [{ id: "cough", present: true }, { id: "fever", present: false }]);
  assert.deepEqual(runDeterministicFixture(byId.get("hx-16")).findings.map(({ id, present }) => ({ id, present })), [{ id: "cough", present: true }, { id: "breathingDifficulty", present: false }]);
  for (const id of ["rg-11", "rg-12", "rg-15"]) assert.equal(runDeterministicFixture(byId.get(id)).findings[0].id, "fever");
});

test("approximate, vague, and relative durations preserve uncertainty metadata", async () => {
  const fixtures = await loadMultilingualFixtures(); const byId = new Map(fixtures.map((fixture) => [fixture.id, fixture]));
  const range = runDeterministicFixture(byId.get("rg-14")).findings[0];
  assert.equal(range.duration, "2-3 days"); assert.deepEqual(range.durationMetadata, { kind: "range", value: null, unit: "day", min: 2, max: 3, qualifier: "approximate" }); assert.equal(range.uncertain, true);
  const vague = runDeterministicFixture(byId.get("gu-16")).findings[0]; assert.equal(vague.duration, null); assert.equal(vague.durationMetadata.kind, "vague"); assert.equal(vague.uncertain, true);
  const relative = runDeterministicFixture(byId.get("rg-15")).findings[0]; assert.equal(relative.duration, "since yesterday"); assert.equal(relative.durationMetadata.kind, "relative");
});

test("contextual duration answers do not manufacture symptoms", async () => {
  const fixture = (await loadMultilingualFixtures()).find((item) => item.id === "ctx-01"); const actual = runDeterministicFixture(fixture);
  assert.deepEqual(actual.findings, []); assert.deepEqual(actual.answer, { kind: "duration", value: "2-3 days" });
});

test("current denial preserves historical status and later explicit updates contradict safely", async () => {
  const fixtures = await loadMultilingualFixtures(); const byId = new Map(fixtures.map((fixture) => [fixture.id, fixture]));
  const historical = runDeterministicFixture(byId.get("rg-19")); assert.equal(historical.findings[0].present, false); assert.equal(historical.findings[0].historical, true);
  const update = runDeterministicFixture(byId.get("rg-10")); assert.equal(update.findings[0].present, true); assert.equal(update.contradiction, true);
});
