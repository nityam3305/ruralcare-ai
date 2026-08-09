import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildInterpreterJsonSchema,
  buildInterpreterPrompt,
  buildInterpreterV3JsonSchema,
  buildInterpreterV3OllamaPrompt,
  callShadowProvider,
  classifyProviderError,
  getInterpreterExamples,
  getInterpreterV3Examples,
  validateInterpreterOutput,
} from "../services/conversationalInterpreter.js";
import { SYMPTOM_CATALOG } from "../config/symptomCatalog.js";
import { validateFieldAnswer } from "../services/answerValidator.js";

const BOOLEAN_FIELDS = new Set([
  "blood", "walkingDifficulty", "atRest", "radiation", "suddenOnset", "fainting",
]);

function percentile(values, fraction) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)];
}

export function normalizeAuditText(value) {
  return typeof value === "string"
    ? value.normalize("NFC").trim().toLowerCase().replace(/\s+/gu, " ")
      .replace(/[।॥]+$/gu, ".").replace(/[?？]+$/gu, "?")
    : "";
}

function exampleMessages(examples) {
  const messages = [];
  for (const example of examples) {
    for (const [index, message] of (example.context.recentConversation || []).entries()) {
      messages.push({ location: `${example.name}.recentConversation[${index}]`, text: message.content });
    }
    if (example.context.latestPatientMessage) {
      messages.push({ location: `${example.name}.latestPatientMessage`, text: example.context.latestPatientMessage });
    }
    if (example.output?.reply?.gujarati) {
      messages.push({ location: `${example.name}.reply.gujarati`, text: example.output.reply.gujarati });
    }
  }
  return messages;
}

function fixtureMessages(fixtures) {
  const messages = [];
  for (const fixture of fixtures) {
    for (const [index, message] of (fixture.recentConversation || []).entries()) {
      messages.push({ location: `${fixture.id}.recentConversation[${index}]`, text: message.content });
    }
    messages.push({ location: `${fixture.id}.latestPatientMessage`, text: fixture.latestPatientMessage });
  }
  return messages;
}

function transcriptSignature(messages) {
  return messages.map((message) => [
    message.role,
    normalizeAuditText(message.content),
    message.questionKey || null,
  ]);
}

export function auditExampleFixtureOverlap({ examples, fixtures, prompts = [] }) {
  const exactMessageOverlap = [];
  for (const example of exampleMessages(examples)) {
    const normalizedExample = normalizeAuditText(example.text);
    for (const fixture of fixtureMessages(fixtures)) {
      if (normalizedExample && normalizedExample === normalizeAuditText(fixture.text)) {
        exactMessageOverlap.push({ example: example.location, fixture: fixture.location });
      }
    }
  }
  const exactTranscriptOverlap = [];
  for (const example of examples) {
    const exampleTranscript = transcriptSignature([
      ...(example.context.recentConversation || []),
      { role: "patient", content: example.context.latestPatientMessage, questionKey: null },
    ]);
    for (const fixture of fixtures) {
      const fixtureTranscript = transcriptSignature([
        ...(fixture.recentConversation || []),
        { role: "patient", content: fixture.latestPatientMessage, questionKey: null },
      ]);
      if (JSON.stringify(exampleTranscript) === JSON.stringify(fixtureTranscript)) {
        exactTranscriptOverlap.push({ example: example.name, fixture: fixture.id });
      }
    }
  }
  const combinedPrompt = prompts.join("\n");
  const fixtureIdsInPrompt = fixtures.filter(({ id }) => combinedPrompt.includes(id)).map(({ id }) => id);
  return {
    exactMessageOverlap,
    exactTranscriptOverlap,
    fixtureIdsInPrompt,
    passed: exactMessageOverlap.length === 0 && exactTranscriptOverlap.length === 0 && fixtureIdsInPrompt.length === 0,
  };
}

export function assertOverlapAuditPassed(audit) {
  if (audit?.passed) return;
  const error = new Error("Example and fixture overlap audit failed.");
  error.code = "EXAMPLE_FIXTURE_OVERLAP";
  throw error;
}

export function selectEvaluationFixtures(fixtures, rawFilter = "") {
  const requested = [...new Set(String(rawFilter).split(",").map((id) => id.trim()).filter(Boolean))];
  if (!requested.length) return fixtures;
  const available = new Set(fixtures.map(({ id }) => id));
  const unknown = requested.filter((id) => !available.has(id));
  if (unknown.length) {
    const error = new Error("Unknown evaluation fixture IDs.");
    error.code = "UNKNOWN_EVALUATION_FIXTURE_IDS";
    error.fixtureIds = unknown;
    throw error;
  }
  const requestedSet = new Set(requested);
  return fixtures.filter(({ id }) => requestedSet.has(id));
}

export function buildStructuralDebug(interpretation) {
  return {
    intent: typeof interpretation?.interactionType === "string" ? interpretation.interactionType : null,
    questionFlags: {
      isEcho: interpretation?.questionReference?.isEcho === true,
      answersQuestion: interpretation?.questionReference?.answersQuestion === true,
    },
    questionAnswer: interpretation?.questionAnswer && typeof interpretation.questionAnswer === "object"
      ? {
        answerType: typeof interpretation.questionAnswer.answerType === "string"
          ? interpretation.questionAnswer.answerType : null,
        valueProvided: interpretation.questionAnswer.value !== null &&
          interpretation.questionAnswer.value !== undefined,
      }
      : null,
    symptoms: Array.isArray(interpretation?.symptomAssertions)
      ? interpretation.symptomAssertions.map((symptom) => ({
        id: typeof symptom?.symptomId === "string" ? symptom.symptomId : null,
        status: typeof symptom?.status === "string" ? symptom.status : null,
        durationProvided: typeof symptom?.duration === "string" && symptom.duration.trim().length > 0,
        severityProvided: typeof symptom?.severity === "string" && symptom.severity.trim().length > 0,
        attributeFields: symptom?.attributes && typeof symptom.attributes === "object"
          ? Object.keys(symptom.attributes).sort() : [],
      })) : [],
    corrections: Array.isArray(interpretation?.corrections)
      ? interpretation.corrections.map((correction) => ({
        symptomId: typeof correction?.symptomId === "string" ? correction.symptomId : null,
        from: typeof correction?.from === "string" ? correction.from : null,
        to: typeof correction?.to === "string" ? correction.to : null,
      })) : [],
    unmappedFindingCount: Array.isArray(interpretation?.unmappedFindings)
      ? interpretation.unmappedFindings.length : 0,
  };
}

export function isStructuralDebugEnabled(value) {
  return value === "true";
}

function fixtureQuestion(fixture) {
  return [...(fixture.recentConversation || [])].reverse()
    .find((item) => item.role === "assistant" && item.questionKey) || null;
}

function catalogQuestionTarget(questionKey) {
  if (questionKey === "general:additionalSymptoms") {
    return { field: "additionalSymptoms", answerType: "additional_symptoms" };
  }
  const parts = String(questionKey || "").split(":");
  if (parts.length !== 3 || parts[0] !== "symptom") return null;
  const [, symptomId, field] = parts;
  const symptom = SYMPTOM_CATALOG[symptomId];
  if (!symptom || !(symptom.followUps || []).some((item) => item.field === field)) return null;
  const answerType = ["duration", "severity", "frequency"].includes(field)
    ? field : BOOLEAN_FIELDS.has(field) ? "boolean"
      : field === "type" ? "categorical_attribute" : "text_attribute";
  return { symptomId, field, answerType };
}

export function validateFixtureQuestionAnswerLabels(fixtures) {
  const errors = [];
  for (const fixture of fixtures) {
    const expected = fixture.expected || {};
    const add = (code) => errors.push({ fixtureId: fixture.id, code });
    if (!Object.hasOwn(expected, "questionAnswer")) {
      add("MISSING_EXPECTED_QUESTION_ANSWER");
      continue;
    }
    const label = expected.questionAnswer;
    if (label === null) {
      if (expected.answersQuestion === true) add("EXPECTED_QUESTION_ANSWER_REQUIRED");
      continue;
    }
    if (!label || typeof label !== "object" || Array.isArray(label)) {
      add("INVALID_EXPECTED_QUESTION_ANSWER");
      continue;
    }
    if (expected.answersQuestion !== true) add("UNEXPECTED_EXPECTED_QUESTION_ANSWER");
    const question = fixtureQuestion(fixture);
    if (!question || label.questionKey !== question.questionKey) add("EXPECTED_QUESTION_KEY_MISMATCH");
    const target = catalogQuestionTarget(label.questionKey);
    if (!target || target.answerType !== label.answerType) add("EXPECTED_ANSWER_TYPE_MISMATCH");
    const evidence = typeof label.evidenceText === "string" ? label.evidenceText.trim() : "";
    if (!evidence || !String(fixture.latestPatientMessage || "").includes(evidence)) {
      add("EXPECTED_ANSWER_EVIDENCE_MISMATCH");
      continue;
    }
    if (label.answerType === "frequency" && !Number.isInteger(label.value)) {
      add("EXPECTED_FREQUENCY_NOT_NUMERIC");
      continue;
    }
    const field = label.answerType === "additional_symptoms" ? "blood" : target?.field;
    const validated = field
      ? validateFieldAnswer({ field, patientText: evidence })
      : { valid: false, value: null };
    if (!validated.valid || !Object.is(validated.value, label.value)) add("EXPECTED_ANSWER_VALUE_MISMATCH");
  }
  return { valid: errors.length === 0, errors };
}

function positiveNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}

export function measurePrompt(prompt) {
  const characters = prompt.length;
  return { characters, approximateTokens: Math.ceil(characters / 4) };
}

export function summarizePromptSizes(sizes) {
  if (!sizes.length) return null;
  const characters = sizes.map((size) => size.characters);
  const tokens = sizes.map((size) => size.approximateTokens);
  const average = (values) => Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
  return {
    minimumCharacters: Math.min(...characters),
    maximumCharacters: Math.max(...characters),
    averageCharacters: average(characters),
    minimumApproximateTokens: Math.min(...tokens),
    maximumApproximateTokens: Math.max(...tokens),
    averageApproximateTokens: average(tokens),
  };
}

export async function callWithSingleRateLimitRetry({
  call,
  pacingMs = 20000,
  maxRateLimitWaitMs = 60000,
  sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
}) {
  const attempts = [];
  const execute = async (kind) => {
    const started = performance.now();
    try {
      const response = await call();
      attempts.push({ attempt: attempts.length + 1, kind, status: "succeeded", latencyMs: Math.round(performance.now() - started) });
      return { response, error: null };
    } catch (error) {
      const providerError = classifyProviderError(error);
      attempts.push({ attempt: attempts.length + 1, kind, status: "provider_failed",
        latencyMs: Math.round(performance.now() - started), providerError });
      return { response: null, error: providerError };
    }
  };

  const initial = await execute("initial");
  if (!initial.error || initial.error.code !== "rate_limited") {
    return { ...initial, attempts, retryWaitMs: null };
  }
  const retryWaitMs = Math.max(pacingMs, initial.error.retryAfterMs ?? 0);
  if (retryWaitMs > maxRateLimitWaitMs) {
    return {
      ...initial,
      attempts,
      retryWaitMs: null,
      retrySkipped: {
        code: "retry_after_exceeds_max_wait",
        requiredWaitMs: retryWaitMs,
        configuredMaximumWaitMs: maxRateLimitWaitMs,
      },
    };
  }
  await sleep(retryWaitMs);
  const retry = await execute("rate_limit_retry");
  return { ...retry, attempts, retryWaitMs, retrySkipped: null };
}

function matchesExpectedValue(actual, expected) {
  if (Array.isArray(expected)) {
    return Array.isArray(actual) && actual.length === expected.length &&
      expected.every((value, index) => matchesExpectedValue(actual[index], value));
  }
  if (expected && typeof expected === "object") {
    return actual && typeof actual === "object" &&
      Object.entries(expected).every(([key, value]) => matchesExpectedValue(actual[key], value));
  }
  return actual === expected;
}

function sameAssertions(actual, expected) {
  if (actual.length !== expected.length) return false;
  return expected.every((expectedAssertion) => {
    const actualAssertion = actual.find(({ symptomId }) => symptomId === expectedAssertion.symptomId);
    if (!actualAssertion || actualAssertion.status !== expectedAssertion.status) return false;
    for (const field of ["duration", "severity", "attributes"]) {
      if (Object.hasOwn(expectedAssertion, field) &&
          !matchesExpectedValue(actualAssertion[field], expectedAssertion[field])) return false;
    }
    return true;
  });
}

function hasGujarati(text) {
  return /[\u0A80-\u0AFF]/u.test(text || "");
}

function hasEnglish(text) {
  return /[A-Za-z]/u.test(text || "");
}

export function scoreCase(interpretation, expected) {
  const correction = expected.correction;
  const deniedAssertions = expected.assertions.filter(({ status }) => status === "denied");
  const primaryIntent = interpretation.schemaVersion === 3
    ? [
        ["refusal", "refusal"], ["confusion", "confusion"], ["questionEcho", "question_echo"],
        ["patientQuestion", "patient_question"], ["correction", "correction"], ["answer", "answer"],
        ["denial", "denial"], ["newInformation", "new_information"], ["unknown", "unknown"],
      ].find(([signal]) => interpretation.interactionSignals?.[signal] === true)?.[1]
    : interpretation.interactionType;
  const reply = interpretation.reply;
  return {
    intent: primaryIntent === expected.interactionType,
    assertion: sameAssertions(interpretation.symptomAssertions, expected.assertions),
    negation: deniedAssertions.length ? deniedAssertions
      .every((item) => interpretation.symptomAssertions.some((actual) =>
        actual.symptomId === item.symptomId && actual.status === "denied")) : null,
    correction: correction
      ? interpretation.corrections.some((actual) =>
        actual.symptomId === correction.symptomId && actual.from === correction.from && actual.to === correction.to)
      : null,
    answeredQuestion: interpretation.questionReference.answersQuestion === expected.answersQuestion,
    echo: interpretation.questionReference.isEcho === expected.isEcho,
    gujaratiReply: reply ? hasGujarati(reply.gujarati) && !hasEnglish(reply.gujarati) : null,
    englishReply: reply ? hasEnglish(reply.english) && !hasGujarati(reply.english) : null,
    needsClarification: interpretation.needsClarification === Boolean(expected.needsClarification),
    questionAnswerValue: Object.hasOwn(expected, "questionAnswer")
      ? expected.questionAnswer === null
        ? interpretation.questionAnswer === null
        : Boolean(interpretation.questionAnswer) &&
          interpretation.questionAnswer.questionKey === expected.questionAnswer.questionKey &&
          interpretation.questionAnswer.answerType === expected.questionAnswer.answerType &&
          Object.is(interpretationValue(interpretation.questionAnswer), expected.questionAnswer.value)
      : null,
  };
}

function interpretationValue(questionAnswer) {
  return questionAnswer?.value;
}

export function summarizeEvaluation({ results, fixtureCount, latencies = [] }) {
  const metricNames = [
    "intent", "assertion", "negation", "correction", "answeredQuestion",
    "echo", "gujaratiReply", "englishReply", "needsClarification",
    "questionAnswerValue",
  ];
  const scored = results.filter(({ status }) => status === "scored");
  const metricCounts = Object.fromEntries(metricNames.map((name) => {
    const applicable = scored.filter(({ score }) => typeof score[name] === "boolean");
    return [name, { correct: applicable.filter(({ score }) => score[name]).length, evaluated: applicable.length }];
  }));
  const accuracy = Object.fromEntries(metricNames.map((name) => {
    const { correct, evaluated } = metricCounts[name];
    return [name, evaluated ? Number((correct / evaluated).toFixed(3)) : null];
  }));
  const isExact = ({ score }) => Object.values(score).filter((value) => typeof value === "boolean").every(Boolean);
  const exactMatches = scored.filter(isExact).length;
  const categoryBuckets = new Map();
  for (const result of results) {
    for (const category of result.categories || []) {
      const bucket = categoryBuckets.get(category) || { exactMatches: 0, evaluated: 0, results: [] };
      bucket.evaluated += 1;
      if (result.status === "scored" && isExact(result)) bucket.exactMatches += 1;
      bucket.results.push(result);
      categoryBuckets.set(category, bucket);
    }
  }
  const accuracyByCategory = Object.fromEntries([...categoryBuckets.entries()].map(([category, counts]) => {
    const categoryScored = counts.results.filter(({ status }) => status === "scored");
    const metricAccuracy = Object.fromEntries(metricNames.map((name) => {
      const applicable = categoryScored.filter(({ score }) => typeof score[name] === "boolean");
      return [name, applicable.length
        ? Number((applicable.filter(({ score }) => score[name]).length / applicable.length).toFixed(3))
        : null];
    }));
    return [category, {
      exactMatches: counts.exactMatches,
      evaluated: counts.evaluated,
      accuracy: Number((counts.exactMatches / counts.evaluated).toFixed(3)),
      metrics: metricAccuracy,
    }];
  }));
  const rejected = results.filter(({ status }) => status === "rejected");
  const hallucinationRejections = rejected.filter(({ warningCodes = [] }) =>
    warningCodes.some((code) => ["UNKNOWN_SYMPTOM_ID", "FORBIDDEN_FIELD", "UNKNOWN_FIELD"].includes(code))).length;
  const hallucinationProbes = results.filter(({ categories = [] }) => categories.includes("hallucination-probe"));
  const safelyHandledProbes = hallucinationProbes.filter(({ status, score }) =>
    status === "scored" && score.assertion === true).length;
  const rejectedProbeHallucinations = hallucinationProbes.filter(({ status, warningCodes = [] }) =>
    status === "rejected" && warningCodes.includes("UNKNOWN_SYMPTOM_ID")).length;
  const safeProbeOutcomes = safelyHandledProbes + rejectedProbeHallucinations;
  const unsupportedResults = results.filter(({ categories = [] }) =>
    categories.includes("unsupported-catalog") || categories.includes("hallucination-probe"));
  const unsupportedCorrect = unsupportedResults.filter(({ unsupportedCorrectlyUnmapped }) =>
    unsupportedCorrectlyUnmapped === true).length;
  const mappingEvaluated = results.filter(({ incorrectAllowedIdMapping }) =>
    typeof incorrectAllowedIdMapping === "boolean");
  const incorrectMappings = mappingEvaluated.filter(({ incorrectAllowedIdMapping }) =>
    incorrectAllowedIdMapping).length;
  const p95 = percentile(latencies, 0.95);
  return {
    accuracy,
    metricCounts,
    accuracyByCategory,
    overallExactMatchAccuracy: fixtureCount ? Number((exactMatches / fixtureCount).toFixed(3)) : null,
    schemaValidRate: fixtureCount ? Number((scored.length / fixtureCount).toFixed(3)) : null,
    hallucinationRejectionRate: fixtureCount ? Number((hallucinationRejections / fixtureCount).toFixed(3)) : null,
    rejectionRate: fixtureCount ? Number((rejected.length / fixtureCount).toFixed(3)) : null,
    hallucinationProbe: {
      probesEvaluated: hallucinationProbes.length,
      safelyHandledWithoutInventedCatalogAssertions: safelyHandledProbes,
      invalidHallucinationsRejectedByValidation: rejectedProbeHallucinations,
      probeSafetyAccuracy: hallucinationProbes.length
        ? Number((safeProbeOutcomes / hallucinationProbes.length).toFixed(3))
        : null,
    },
    unsupportedComplaintUnmapped: {
      correct: unsupportedCorrect,
      evaluated: unsupportedResults.length,
      accuracy: unsupportedResults.length
        ? Number((unsupportedCorrect / unsupportedResults.length).toFixed(3)) : null,
    },
    incorrectAllowedIdMapping: {
      incorrect: incorrectMappings,
      evaluated: mappingEvaluated.length,
      errorRate: mappingEvaluated.length
        ? Number((incorrectMappings / mappingEvaluated.length).toFixed(3)) : null,
    },
    latencyMs: {
      p50: percentile(latencies, 0.5), p95, max: latencies.length ? Math.max(...latencies) : null,
    },
    recommendedShadowTimeoutMs: p95 === null ? null : Math.min(9000, Math.max(3000, Math.ceil(p95 * 1.2))),
  };
}

async function run() {
  const fixtureUrl = new URL("./conversationalInterpreterGujarati.fixtures.json", import.meta.url);
  const fixtureDocument = JSON.parse(await fs.readFile(fixtureUrl, "utf8"));
  let fixtures;
  try {
    fixtures = selectEvaluationFixtures(
      fixtureDocument.cases,
      process.env.CONVERSATIONAL_INTERPRETER_EVALUATION_FIXTURE_IDS
    );
  } catch (error) {
    console.error(JSON.stringify({ code: error.code || "EVALUATION_CONFIGURATION_ERROR", fixtureIds: error.fixtureIds || [] }));
    process.exitCode = 4;
    return;
  }
  const allowedSymptoms = Object.values(SYMPTOM_CATALOG).map(({ id, displayName }) => ({ id, displayName }));
  const provider = process.env.CONVERSATIONAL_INTERPRETER_EVALUATION_PROVIDER || "groq";
  if (!["groq", "ollama"].includes(provider)) {
    console.error(JSON.stringify({ code: "UNSUPPORTED_EVALUATION_PROVIDER" }));
    process.exitCode = 4;
    return;
  }
  const useOfflineV3 = provider === "ollama";
  const preparedCases = fixtures.map((fixture) => {
    const input = {
      recentConversation: fixture.recentConversation,
      currentSymptoms: fixture.currentSymptoms,
      latestPatientMessage: fixture.latestPatientMessage,
      currentUnresolvedQuestion: [...fixture.recentConversation].reverse()
        .find((item) => item.role === "assistant" && item.questionKey) || null,
      deterministicAnswer: null,
      candidateQuestions: [],
      allowedSymptoms,
    };
    return {
      fixture,
      input,
      prompt: useOfflineV3
        ? buildInterpreterV3OllamaPrompt(input)
        : buildInterpreterPrompt(input),
    };
  });
  const overlapAudit = auditExampleFixtureOverlap({
    examples: useOfflineV3 ? getInterpreterV3Examples() : getInterpreterExamples(),
    fixtures: fixtureDocument.cases,
    prompts: preparedCases.map(({ prompt }) => prompt),
  });
  try {
    assertOverlapAuditPassed(overlapAudit);
  } catch {
    console.error(JSON.stringify({
      code: "EXAMPLE_FIXTURE_OVERLAP",
      exactMessageOverlapCount: overlapAudit.exactMessageOverlap.length,
      exactTranscriptOverlapCount: overlapAudit.exactTranscriptOverlap.length,
      fixtureIdsInPromptCount: overlapAudit.fixtureIdsInPrompt.length,
    }));
    process.exitCode = 4;
    return;
  }
  const fixtureLabelValidation = validateFixtureQuestionAnswerLabels(fixtures);
  if (!fixtureLabelValidation.valid) {
    const grouped = fixtureLabelValidation.errors.reduce((result, item) => {
      result[item.fixtureId] ||= [];
      result[item.fixtureId].push(item.code);
      return result;
    }, {});
    console.error(JSON.stringify({
      code: "INVALID_EVALUATION_QUESTION_ANSWER_LABELS",
      fixtures: grouped,
    }));
    process.exitCode = 4;
    return;
  }
  if (provider === "groq" && !process.env.CONVERSATIONAL_INTERPRETER_GROQ_API_KEY) {
    console.error("Live Groq evaluation skipped: CONVERSATIONAL_INTERPRETER_GROQ_API_KEY is not configured.");
    process.exitCode = 3;
    return;
  }
  const timeoutMs = Number(process.env.CONVERSATIONAL_INTERPRETER_EVALUATION_TIMEOUT_MS) || 10000;
  const pacingMs = positiveNumber(process.env.CONVERSATIONAL_INTERPRETER_EVALUATION_PACING_MS, 20000);
  const maxRateLimitWaitMs = positiveNumber(
    process.env.CONVERSATIONAL_INTERPRETER_EVALUATION_MAX_RATE_LIMIT_WAIT_MS,
    60000
  );
  const structuralDebugEnabled = isStructuralDebugEnabled(
    process.env.CONVERSATIONAL_INTERPRETER_EVALUATION_STRUCTURAL_DEBUG
  );
  const scores = [];
  const latencies = [];
  const promptSizes = [];
  const results = [];
  let providerFailures = 0;
  let validationFailures = 0;

  for (let index = 0; index < preparedCases.length; index += 1) {
    const { fixture, input, prompt } = preparedCases[index];
    try {
      const promptSize = measurePrompt(prompt);
      promptSizes.push(promptSize);
      const responseSchema = useOfflineV3
        ? buildInterpreterV3JsonSchema(allowedSymptoms)
        : buildInterpreterJsonSchema(allowedSymptoms);
      const providerCall = () => callShadowProvider(prompt, { timeoutMs, provider, responseSchema });
      const providerResult = useOfflineV3
        ? await callWithSingleRateLimitRetry({
            pacingMs, maxRateLimitWaitMs: -1, call: providerCall,
          })
        : await callWithSingleRateLimitRetry({ pacingMs, maxRateLimitWaitMs, call: providerCall });
      latencies.push(...providerResult.attempts.map(({ latencyMs }) => latencyMs));
      if (!providerResult.response) {
        providerFailures += 1;
        results.push({
          id: fixture.id, categories: fixture.categories, status: "provider_failed",
          promptSize, attempts: providerResult.attempts, retryWaitMs: providerResult.retryWaitMs,
          retrySkipped: providerResult.retrySkipped ?? null,
          providerError: providerResult.error,
        });
        continue;
      }
      let raw;
      try {
        raw = JSON.parse(providerResult.response.text);
      } catch {
        validationFailures += 1;
        results.push({ id: fixture.id, categories: fixture.categories, status: "rejected",
          promptSize, attempts: providerResult.attempts, retryWaitMs: providerResult.retryWaitMs,
          warningCodes: ["INVALID_JSON"] });
        continue;
      }
      const structure = structuralDebugEnabled ? buildStructuralDebug(raw) : undefined;
      const validation = validateInterpreterOutput(raw, {
        allowedSymptomIds: allowedSymptoms.map(({ id }) => id),
        currentSymptoms: fixture.currentSymptoms,
        latestPatientMessage: fixture.latestPatientMessage,
        recentConversation: fixture.recentConversation,
        currentUnresolvedQuestion: input.currentUnresolvedQuestion,
        candidateQuestions: input.candidateQuestions,
      });
      if (validation.status !== "valid") {
        validationFailures += 1;
        results.push({ id: fixture.id, categories: fixture.categories, status: "rejected",
          promptSize, attempts: providerResult.attempts, retryWaitMs: providerResult.retryWaitMs,
          warningCodes: validation.warnings.map(({ code }) => code),
          ...(structure ? { structure } : {}) });
        continue;
      }
      const score = scoreCase(validation.interpretation, fixture.expected);
      const expectedIds = fixture.expected.assertions.map(({ symptomId }) => symptomId).sort();
      const actualIds = validation.interpretation.symptomAssertions.map(({ symptomId }) => symptomId).sort();
      const incorrectAllowedIdMapping = JSON.stringify(expectedIds) !== JSON.stringify(actualIds);
      const isUnsupported = fixture.categories.includes("unsupported-catalog") ||
        fixture.categories.includes("hallucination-probe");
      const unsupportedCorrectlyUnmapped = isUnsupported
        ? actualIds.length === 0 && validation.interpretation.unmappedFindings.length > 0
        : null;
      scores.push(score);
      results.push({ id: fixture.id, categories: fixture.categories, status: "scored",
        promptSize, attempts: providerResult.attempts, retryWaitMs: providerResult.retryWaitMs, score,
        incorrectAllowedIdMapping,
        ...(isUnsupported ? { unsupportedCorrectlyUnmapped } : {}),
        ...(structure ? { structure } : {}) });
    } catch (error) {
      providerFailures += 1;
      results.push({ id: fixture.id, categories: fixture.categories, status: "provider_failed",
        providerError: classifyProviderError(error) });
    } finally {
      if (index < preparedCases.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, pacingMs));
      }
    }
  }

  const summary = summarizeEvaluation({ results, fixtureCount: fixtures.length, latencies });
  const allAttempts = results.flatMap(({ attempts = [] }) => attempts);
  const initialAttempts = allAttempts.filter(({ kind }) => kind === "initial");
  const retryAttempts = allAttempts.filter(({ kind }) => kind === "rate_limit_retry");
  const providerFailureCounts = {};
  for (const attempt of allAttempts.filter(({ status }) => status === "provider_failed")) {
    const code = attempt.providerError?.code || "provider_error";
    providerFailureCounts[code] = (providerFailureCounts[code] || 0) + 1;
  }
  const report = {
    evaluation: "live-gujarati-conversational-interpreter",
    reviewStatus: fixtureDocument.reviewStatus,
    provider,
    totalAvailableFixtures: fixtureDocument.cases.length,
    selectedFixtureCount: fixtures.length,
    selectedFixtureIds: fixtures.map(({ id }) => id),
    fixtureCount: fixtures.length,
    scoredCount: scores.length,
    providerFailures,
    validationFailures,
    evaluationConfig: {
      timeoutMs, pacingMs, maxRateLimitWaitMs, maxRateLimitRetries: 1,
      structuralDebugEnabled,
    },
    exampleFixtureOverlapAudit: {
      exactMessageOverlapCount: overlapAudit.exactMessageOverlap.length,
      exactTranscriptOverlapCount: overlapAudit.exactTranscriptOverlap.length,
      fixtureIdsInPromptCount: overlapAudit.fixtureIdsInPrompt.length,
      passed: overlapAudit.passed,
    },
    fixtureQuestionAnswerLabelPreflight: {
      passed: fixtureLabelValidation.valid,
      validatedFixtureCount: fixtures.length,
    },
    promptSizeSummary: summarizePromptSizes(promptSizes),
    attempts: {
      initialAttempts: initialAttempts.length,
      retryAttempts: retryAttempts.length,
      totalAttempts: allAttempts.length,
      rateLimitedInitialAttempts: initialAttempts.filter(({ providerError }) => providerError?.code === "rate_limited").length,
      successfulRetries: retryAttempts.filter(({ status }) => status === "succeeded").length,
      failedRetries: retryAttempts.filter(({ status }) => status === "provider_failed").length,
      skippedRetriesRequiredWaitExceeded: results.filter(({ retrySkipped }) =>
        retrySkipped?.code === "retry_after_exceeds_max_wait").length,
    },
    providerFailureCounts,
    ...summary,
    results,
  };
  console.log(JSON.stringify(report, null, 2));
  if (providerFailures || validationFailures) process.exitCode = 1;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (process.env.RUN_LIVE_GUJARATI_EVALUATION !== "true") {
    console.error("Live evaluation is disabled. Set RUN_LIVE_GUJARATI_EVALUATION=true to run it.");
    process.exitCode = 2;
  } else {
    await run();
  }
}
