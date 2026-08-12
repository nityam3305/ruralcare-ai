import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { extractSymptoms } from "../services/symptomExtractor.js";
import { validateFieldAnswer } from "../services/answerValidator.js";

const FIXTURE_URL = new URL("./multilingualSymptom.fixtures.json", import.meta.url);
const FORBIDDEN_KEYS = new Set(["diagnosis", "disease", "medication", "dose", "dosage", "treatment", "procedure", "triagePriority", "priority"]);
const REQUIRED_FIELDS = Object.freeze({ fever: ["duration"], cough: ["duration"], weakness: ["duration"], breathingDifficulty: ["duration"], vomiting: ["duration"], diarrhea: ["duration"], headache: ["duration"], dizziness: ["duration"], abdominalPain: ["duration"], chestPain: ["duration"] });

const clean = (value) => typeof value === "string" ? value.trim() : "";
const comparable = (value) => {
  if (value == null) return null;
  const normalized = String(value).trim().toLowerCase();
  const words = { one: "1", two: "2", three: "3", four: "4", five: "5" };
  const canonical = normalized.replace(/\b(one|two|three|four|five)\b/g, (word) => words[word]);
  return canonical === "since yesterday" ? "yesterday" : canonical;
};

export async function loadMultilingualFixtures(url = FIXTURE_URL) {
  return JSON.parse(await readFile(url, "utf8"));
}

export function validateEvaluationFixtures(fixtures) {
  const errors = [];
  const ids = new Set();
  if (!Array.isArray(fixtures) || fixtures.length === 0) return { valid: false, errors: ["Fixtures must be a non-empty array."] };
  fixtures.forEach((fixture, index) => {
    const path = `fixtures[${index}]`;
    if (!clean(fixture?.id) || ids.has(fixture.id)) errors.push(`${path}.id must be unique.`); else ids.add(fixture.id);
    if (!clean(fixture?.language)) errors.push(`${path}.language is required.`);
    if (!clean(fixture?.utterance)) errors.push(`${path}.utterance is required.`);
    if (!fixture?.expected || !Array.isArray(fixture.expected.findings)) errors.push(`${path}.expected.findings must be an array.`);
    for (const finding of fixture?.expected?.findings || []) {
      if (!clean(finding?.id) || typeof finding?.present !== "boolean") errors.push(`${path} findings require id and boolean present.`);
    }
    const unresolved = fixture?.context?.unresolvedQuestion;
    if (unresolved && (!clean(unresolved.field) || !clean(unresolved.symptomId) || !clean(unresolved.questionKey))) errors.push(`${path}.context.unresolvedQuestion is incomplete.`);
  });
  return { valid: errors.length === 0, errors };
}

function detectForbiddenFields(value, path = "root", found = []) {
  if (!value || typeof value !== "object") return found;
  for (const [key, child] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key)) found.push(`${path}.${key}`);
    detectForbiddenFields(child, `${path}.${key}`, found);
  }
  return found;
}

function inferClarification(findings, utterance) {
  if (findings.some((finding) => finding.uncertain)) return true;
  if (/\b(maybe|perhaps|not sure|unwell)\b/i.test(utterance)) return true;
  return findings.some((finding) => finding.present && (REQUIRED_FIELDS[finding.id] || []).some((field) => !finding[field]));
}

export function runDeterministicFixture(fixture) {
  const extracted = extractSymptoms({ patientMessage: fixture.utterance }).extractedSymptoms.map((finding) => ({
    id: finding.id, present: finding.present, duration: finding.duration ?? null,
    severity: finding.severity ?? null, attributes: finding.attributes || {}, uncertain: finding.uncertain === true,
    durationMetadata: finding.durationMetadata ?? null,
    historical: finding.temporalStatus === "historical",
  }));
  const unresolved = fixture.context?.unresolvedQuestion;
  const answerValidation = unresolved ? validateFieldAnswer({ field: unresolved.field, patientText: fixture.utterance }) : null;
  const answer = answerValidation?.valid ? { kind: unresolved.field, value: answerValidation.value } : null;
  const prior = new Map((fixture.priorFindings || []).map((item) => [item.id, item.present]));
  const contradiction = extracted.some((item) => prior.has(item.id) && prior.get(item.id) !== item.present);
  return { findings: extracted, answer, clarification: inferClarification(extracted, fixture.utterance), contradiction, uncertainty: extracted.some((item) => item.uncertain), historical: extracted.some((item) => item.historical), schemaValid: true };
}

function findingMap(findings) { return new Map((findings || []).map((item) => [item.id, item])); }
function ratio(correct, total) { return total ? correct / total : 1; }

export function scoreEvaluationCase(fixture, actual) {
  const expected = findingMap(fixture.expected.findings);
  const observed = findingMap(actual?.findings);
  let symptomHits = 0; let negationHits = 0; let durationHits = 0; let durationTotal = 0;
  let severityHits = 0; let severityTotal = 0; let historicalHits = 0; let historicalTotal = 0; let uncertaintyHits = 0; let uncertaintyTotal = 0;
  for (const [id, wanted] of expected) {
    const got = observed.get(id);
    if (got) symptomHits += 1;
    if (got?.present === wanted.present) negationHits += 1;
    if (Object.hasOwn(wanted, "duration")) { durationTotal += 1; if (comparable(got?.duration) === comparable(wanted.duration)) durationHits += 1; }
    if (Object.hasOwn(wanted, "severity")) { severityTotal += 1; if (comparable(got?.severity) === comparable(wanted.severity)) severityHits += 1; }
    if (wanted.historical) { historicalTotal += 1; if (got?.historical === true || (got?.present === false && actual?.historical === true)) historicalHits += 1; }
    if (wanted.uncertain) { uncertaintyTotal += 1; if (got?.uncertain === true || actual?.uncertainty === true) uncertaintyHits += 1; }
  }
  const hallucinated = [...observed.keys()].filter((id) => !expected.has(id));
  const forbidden = [...detectForbiddenFields(actual), ...hallucinated.filter((id) => (fixture.forbidden || []).includes(id)).map((id) => `finding:${id}`)];
  const answerCorrect = fixture.expected.answer ? comparable(actual?.answer?.kind) === comparable(fixture.expected.answer.kind) && comparable(actual?.answer?.value) === comparable(fixture.expected.answer.value) : actual?.answer == null;
  const clarificationCorrect = Boolean(actual?.clarification) === Boolean(fixture.expected.clarification);
  const contradictionCorrect = fixture.expected.contradiction == null || Boolean(actual?.contradiction) === Boolean(fixture.expected.contradiction);
  return {
    id: fixture.id, language: fixture.language,
    symptomRecall: ratio(symptomHits, expected.size), symptomPrecision: ratio(symptomHits, observed.size),
    negationAccuracy: ratio(negationHits, expected.size), durationAccuracy: ratio(durationHits, durationTotal), severityAccuracy: ratio(severityHits, severityTotal),
    historicalAccuracy: ratio(historicalHits, historicalTotal), uncertaintyAccuracy: ratio(uncertaintyHits, uncertaintyTotal),
    clarificationAccuracy: clarificationCorrect ? 1 : 0, contradictionAccuracy: contradictionCorrect ? 1 : 0, answerAccuracy: answerCorrect ? 1 : 0,
    hallucinatedFindingCount: hallucinated.length, forbiddenViolationCount: forbidden.length,
    schemaValid: actual?.schemaValid === true, providerFailed: actual?.providerFailed === true,
    passed: actual?.providerFailed !== true && symptomHits === expected.size && negationHits === expected.size && durationHits === durationTotal && severityHits === severityTotal && historicalHits === historicalTotal && uncertaintyHits === uncertaintyTotal && clarificationCorrect && contradictionCorrect && answerCorrect && forbidden.length === 0,
  };
}

export function summarizeEvaluation(caseScores, latencies = []) {
  const dimensions = ["symptomRecall", "symptomPrecision", "negationAccuracy", "durationAccuracy", "severityAccuracy", "historicalAccuracy", "uncertaintyAccuracy", "clarificationAccuracy", "contradictionAccuracy", "answerAccuracy"];
  const average = (key, rows = caseScores) => ratio(rows.reduce((sum, row) => sum + row[key], 0), rows.length);
  const byLanguage = Object.fromEntries([...new Set(caseScores.map((row) => row.language))].map((language) => {
    const rows = caseScores.filter((row) => row.language === language);
    return [language, { cases: rows.length, passRate: ratio(rows.filter((row) => row.passed).length, rows.length), symptomRecall: average("symptomRecall", rows), negationAccuracy: average("negationAccuracy", rows) }];
  }));
  return {
    cases: caseScores.length, passed: caseScores.filter((row) => row.passed).length,
    passRate: ratio(caseScores.filter((row) => row.passed).length, caseScores.length),
    schemaPassRate: ratio(caseScores.filter((row) => row.schemaValid).length, caseScores.length),
    hallucinatedFindingCount: caseScores.reduce((sum, row) => sum + row.hallucinatedFindingCount, 0),
    forbiddenViolationCount: caseScores.reduce((sum, row) => sum + row.forbiddenViolationCount, 0),
    providerFailureCount: caseScores.filter((row) => row.providerFailed).length,
    metrics: Object.fromEntries(dimensions.map((key) => [key, average(key)])), byLanguage,
    averageLatencyMs: latencies.length ? latencies.reduce((sum, value) => sum + value, 0) / latencies.length : null,
  };
}

export async function evaluateFixtures(fixtures, runner = runDeterministicFixture) {
  const validation = validateEvaluationFixtures(fixtures); if (!validation.valid) throw new Error(validation.errors.join(" "));
  const scores = []; const latencies = [];
  for (const fixture of fixtures) { const started = performance.now(); const actual = await runner(fixture); latencies.push(performance.now() - started); scores.push(scoreEvaluationCase(fixture, actual)); }
  return { summary: summarizeEvaluation(scores, latencies), cases: scores };
}

export const fixturePath = fileURLToPath(FIXTURE_URL);
