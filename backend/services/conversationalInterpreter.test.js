import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";

import {
  buildInterpreterJsonSchema,
  buildInterpreterPrompt,
  buildInterpreterV3JsonSchema,
  buildInterpreterV3OllamaPrompt,
  buildInterpreterV3Prompt,
  callShadowProvider,
  classifyProviderError,
  compareShadowWithProduction,
  createInterpreterInput,
  emitShadowEvent,
  getGroqResponseFormat,
  getInterpreterExamples,
  getInterpreterV3Examples,
  runConversationInterpreterShadow,
  runValidatedConversationInterpreter,
  validateInterpreterOutput,
} from "./conversationalInterpreter.js";
import {
  CONVERSATIONAL_INTERPRETER_CONFIG,
  CONVERSATIONAL_INTERPRETER_OFFLINE_CONFIG,
  isLoopbackOllamaUrl,
} from "../config/constants.js";
import {
  assertOverlapAuditPassed,
  auditExampleFixtureOverlap,
  buildStructuralDebug,
  callWithSingleRateLimitRetry,
  measurePrompt,
  normalizeAuditText,
  isStructuralDebugEnabled,
  scoreCase,
  selectEvaluationFixtures,
  summarizePromptSizes,
  summarizeEvaluation,
  validateFixtureQuestionAnswerLabels,
} from "../evaluation/runConversationalInterpreterGujarati.js";

const EVALUATION_FIXTURES = JSON.parse(await fs.readFile(
  new URL("../evaluation/conversationalInterpreterGujarati.fixtures.json", import.meta.url),
  "utf8"
));

test("offline interpreter defaults safely and accepts only loopback Ollama URLs", () => {
  assert.equal(CONVERSATIONAL_INTERPRETER_OFFLINE_CONFIG.enabled, false);
  assert.equal(CONVERSATIONAL_INTERPRETER_OFFLINE_CONFIG.model, "gemma3:4b");
  assert.equal(CONVERSATIONAL_INTERPRETER_OFFLINE_CONFIG.timeoutMs, 30000);
  assert.equal(CONVERSATIONAL_INTERPRETER_OFFLINE_CONFIG.numPredict <= 900, true);
  for (const url of ["http://localhost:11434", "http://127.0.0.1:11434", "http://[::1]:11434"]) {
    assert.equal(isLoopbackOllamaUrl(url), true);
  }
  for (const url of ["https://ollama.example.com", "http://192.168.1.20:11434", "not-a-url"]) {
    assert.equal(isLoopbackOllamaUrl(url), false);
  }
});

test("Ollama v3 uses bounded local JSON generation once without reading Groq", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.CONVERSATIONAL_INTERPRETER_GROQ_API_KEY;
  let calls = 0;
  process.env.CONVERSATIONAL_INTERPRETER_GROQ_API_KEY = "x";
  globalThis.fetch = async (_url, request) => {
    calls += 1;
    const body = JSON.parse(request.body);
    assert.equal(body.model, "gemma3:4b");
    assert.equal(body.format, "json");
    assert.equal(body.keep_alive, "30m");
    assert.equal(body.options.temperature, 0);
    assert.equal(body.options.num_predict, 900);
    assert.equal(body.options.num_ctx, 8192);
    return { ok: true, json: async () => ({ response: "{}" }) };
  };
  try {
    await callShadowProvider("local prompt", {
      timeoutMs: 100,
      provider: "ollama",
      ollamaConfig: {
        url: "http://127.0.0.1:11434", model: "gemma3:4b", keepAlive: "30m",
        numPredict: 900, numCtx: 8192,
      },
    });
    assert.equal(calls, 1);
    await assert.rejects(() => callShadowProvider("local prompt", {
      timeoutMs: 100, provider: "ollama",
      ollamaConfig: { url: "http://10.0.0.5:11434", model: "gemma3:4b" },
    }), { code: "OLLAMA_NON_LOCAL_URL" });
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.CONVERSATIONAL_INTERPRETER_GROQ_API_KEY;
    else process.env.CONVERSATIONAL_INTERPRETER_GROQ_API_KEY = originalKey;
  }
});

test("offline v3 treats any partial clinical validation as an atomic failure", async () => {
  const latestPatientMessage = "મને માથું દુખે છે";
  const output = validV3({
    symptomAssertions: [{ symptomId: "invented", status: "present", duration: null,
      severity: null, attributes: {}, evidenceText: latestPatientMessage }],
  });
  await assert.rejects(() => runValidatedConversationInterpreter({
    input: { patientMessage: latestPatientMessage, conversation: [], existingSymptoms: [] },
    timeoutMs: 100, provider: "ollama", schemaVersion: 3,
    providerCall: async (prompt) => {
      assert.match(prompt, /running locally/);
      return { text: JSON.stringify(output), provider: "ollama", model: "gemma3:4b" };
    },
  }), { code: "INTERPRETER_VALIDATION_FAILED" });
  assert.match(buildInterpreterV3OllamaPrompt(createInterpreterInput({
    patientMessage: latestPatientMessage, conversation: [], existingSymptoms: [],
  })), /CANONICAL SCHEMA V3/);
});

test("local v3 evaluation scores canonical signals without requiring model-written replies", () => {
  const score = scoreCase(validV3({
    interactionSignals: { answer: true, newInformation: false, correction: false,
      denial: false, patientQuestion: false, confusion: false, questionEcho: false,
      refusal: false, unknown: false },
    questionReference: { questionKey: "symptom:vomiting:frequency", isEcho: false, answersQuestion: true },
    questionAnswer: { questionKey: "symptom:vomiting:frequency", answerType: "frequency",
      value: 2, evidenceText: "બે વખત" },
  }), {
    interactionType: "answer", assertions: [], correction: null,
    answersQuestion: true, isEcho: false, needsClarification: false,
    questionAnswer: { questionKey: "symptom:vomiting:frequency", answerType: "frequency", value: 2 },
  });
  assert.equal(score.intent, true);
  assert.equal(score.questionAnswerValue, true);
  assert.equal(score.gujaratiReply, null);
  assert.equal(score.englishReply, null);
});

function validOutput(overrides = {}) {
  return {
    schemaVersion: 1,
    detectedLanguage: "Gujarati",
    englishMeaning: "I have a fever.",
    interactionType: "new_information",
    questionReference: { questionKey: null, isEcho: false, answersQuestion: false },
    symptomAssertions: [
      { symptomId: "fever", status: "present", duration: null, severity: null, attributes: {} },
    ],
    corrections: [],
    reply: { gujarati: "સમજાયું.", english: "Understood." },
    needsClarification: false,
    confidence: 0.95,
    ...overrides,
  };
}

function questionContext(questionKey, content = "Question") {
  const question = { role: "assistant", content, questionKey };
  return {
    recentConversation: [question],
    currentUnresolvedQuestion: question,
  };
}

function heldOutExample(name) {
  const example = getInterpreterExamples().find((item) => item.name === name);
  return structuredClone(example);
}

function validV3(overrides = {}) {
  return {
    schemaVersion: 3, detectedLanguage: "Gujarati", englishMeaning: "Patient information.",
    suggestedDialogueAction: "acknowledge_and_continue", suggestedQuestionKey: null,
    interactionSignals: { answer: false, newInformation: true, correction: false, denial: false,
      patientQuestion: false, confusion: false, questionEcho: false, refusal: false, unknown: false },
    questionReference: { questionKey: null, isEcho: false, answersQuestion: false },
    questionAnswer: null, patientQuestion: null, symptomAssertions: [], corrections: [],
    unmappedFindings: [], acknowledgementIntent: { type: "information_noted", evidenceText: null },
    needsClarification: false, confidence: 0.9, ...overrides,
  };
}

test("v3 schema and prompt are separate from unchanged v1/v2 contracts", () => {
  const input = createInterpreterInput({ patientMessage: "મને તાવ છે", deterministicAnswer: null,
    candidateQuestions: [{ questionKey: "symptom:fever:duration" }] });
  assert.equal(buildInterpreterV3JsonSchema(input.allowedSymptoms).properties.schemaVersion.enum[0], 3);
  const prompt = buildInterpreterV3Prompt(input);
  assert.match(prompt, /suggestedDialogueAction/);
  assert.match(prompt, /suggestedQuestionKey/);
  assert.match(prompt, /deterministicAnswer/);
  assert.doesNotMatch(prompt, /recommendation"/);
  assert.equal(validateInterpreterOutput(validOutput()).status, "valid");
});

test("v3 partial validation preserves unrelated grounded clinical units", () => {
  const latest = "મને તાવ છે અને ઉધરસ નથી";
  const raw = validV3({ symptomAssertions: [
    { symptomId: "fever", status: "present", duration: "sometime", severity: "extreme", attributes: {}, evidenceText: "તાવ છે" },
    { symptomId: "cough", status: "denied", duration: null, severity: null, attributes: {}, evidenceText: "ઉધરસ નથી" },
    { symptomId: "invented", status: "present", duration: null, severity: null, attributes: {}, evidenceText: "તાવ છે" },
  ] });
  const result = validateInterpreterOutput(raw, { latestPatientMessage: latest, currentSymptoms: [],
    allowedSymptomIds: ["fever", "cough"], candidateQuestions: [] });
  assert.equal(result.status, "partial");
  assert.deepEqual(result.interpretation.symptomAssertions.map(({ symptomId }) => symptomId), ["fever", "cough"]);
  assert.equal(result.interpretation.symptomAssertions[0].duration, null);
  assert.equal(result.interpretation.symptomAssertions[0].severity, null);
});

test("v3 evidence validation removes only mismatched optional severity and duration", () => {
  const latest = "મને તાવ હળવો છે અને ઉધરસ ત્રણ દિવસથી છે";
  const result = validateInterpreterOutput(validV3({ symptomAssertions: [
    { symptomId: "fever", status: "present", duration: null, severity: "severe", attributes: {}, evidenceText: "તાવ હળવો છે" },
    { symptomId: "cough", status: "present", duration: "2 days", severity: null, attributes: {}, evidenceText: "ઉધરસ ત્રણ દિવસથી છે" },
  ] }), { latestPatientMessage: latest, currentSymptoms: [],
    allowedSymptomIds: ["fever", "cough"], candidateQuestions: [] });
  assert.equal(result.status, "partial");
  assert.equal(result.interpretation.symptomAssertions[0].severity, null);
  assert.equal(result.interpretation.symptomAssertions[1].duration, null);
  assert.deepEqual(result.interpretation.symptomAssertions.map(({ symptomId }) => symptomId), ["fever", "cough"]);
});

test("v3 evidence validation retains matching Gujarati severity and duration", () => {
  const latest = "મને તાવ સખત છે અને ઉધરસ ત્રણ દિવસથી છે";
  const result = validateInterpreterOutput(validV3({ symptomAssertions: [
    { symptomId: "fever", status: "present", duration: null, severity: "severe", attributes: {}, evidenceText: "તાવ સખત છે" },
    { symptomId: "cough", status: "present", duration: "3 days", severity: null, attributes: {}, evidenceText: "ઉધરસ ત્રણ દિવસથી છે" },
  ] }), { latestPatientMessage: latest, currentSymptoms: [],
    allowedSymptomIds: ["fever", "cough"], candidateQuestions: [] });
  assert.equal(result.status, "valid");
  assert.equal(result.interpretation.symptomAssertions[0].severity, "severe");
  assert.equal(result.interpretation.symptomAssertions[1].duration, "3 days");
});

test("v3 accepts grounded qualitative frequency while version 2 remains numeric-only", () => {
  const questionKey = "symptom:vomiting:frequency";
  const context = {
    latestPatientMessage: "બહુ વાર",
    currentSymptoms: [{ id: "vomiting", present: true, attributes: {} }],
    currentUnresolvedQuestion: { questionKey },
    allowedSymptomIds: ["vomiting"],
    candidateQuestions: [],
  };
  const v3 = validateInterpreterOutput(validV3({
    interactionSignals: { ...validV3().interactionSignals, answer: true, newInformation: false },
    questionReference: { questionKey, isEcho: false, answersQuestion: true },
    questionAnswer: { questionKey, answerType: "frequency", value: "many", evidenceText: "બહુ વાર" },
    acknowledgementIntent: { type: "answer_received", evidenceText: "બહુ વાર" },
  }), context);
  assert.equal(v3.status, "valid");
  assert.deepEqual(v3.interpretation.questionAnswer, {
    questionKey, answerType: "frequency", value: "many", evidenceText: "બહુ વાર",
  });

  const v2Example = heldOutExample("contextual frequency");
  v2Example.context.latestPatientMessage = "બહુ વાર";
  v2Example.output.questionAnswer.value = "many";
  v2Example.output.questionAnswer.evidenceText = "બહુ વાર";
  assert.equal(validateInterpreterOutput(v2Example.output, {
    ...v2Example.context, latestPatientMessage: "બહુ વાર",
  }).status, "rejected");
});

test("v3 qualitative frequency must match exact grounded evidence", () => {
  const questionKey = "symptom:vomiting:frequency";
  const result = validateInterpreterOutput(validV3({
    interactionSignals: { ...validV3().interactionSignals, answer: true, newInformation: false },
    questionReference: { questionKey, isEcho: false, answersQuestion: true },
    questionAnswer: { questionKey, answerType: "frequency", value: "few", evidenceText: "બહુ વાર" },
  }), {
    latestPatientMessage: "બહુ વાર", currentSymptoms: [{ id: "vomiting", present: true }],
    currentUnresolvedQuestion: { questionKey }, allowedSymptomIds: ["vomiting"], candidateQuestions: [],
  });
  assert.equal(result.status, "partial");
  assert.equal(result.interpretation.questionAnswer, null);
});

test("v3 prompt uses four complete compact held-out examples", () => {
  const examples = getInterpreterV3Examples();
  assert.equal(examples.length, 4);
  for (const example of examples) {
    assert.equal(example.output.schemaVersion, 3);
    assert.ok(Object.hasOwn(example.output, "questionAnswer"));
    assert.ok(Object.hasOwn(example.output, "patientQuestion"));
    assert.ok(Array.isArray(example.output.symptomAssertions));
    assert.ok(Array.isArray(example.output.corrections));
    assert.ok(Array.isArray(example.output.unmappedFindings));
    assert.ok(example.output.acknowledgementIntent);
  }
  const prompt = buildInterpreterV3Prompt(createInterpreterInput({
    patientMessage: "અલગ તપાસ સંદેશ", candidateQuestions: [],
  }));
  assert.ok(prompt.length <= 12000, `v3 prompt was ${prompt.length} characters`);
  assert.match(prompt, /clause/);
  assert.match(prompt, /mixed intents/i);
  assert.match(prompt, /exact latest-message substring/i);
});

test("v3 conflicting answer/assertion drops that unit but retains unrelated symptoms", () => {
  const key = "symptom:fever:severity";
  const raw = validV3({
    questionReference: { questionKey: key, isEcho: false, answersQuestion: true },
    questionAnswer: { questionKey: key, answerType: "severity", value: "severe", evidenceText: "ગંભીર" },
    symptomAssertions: [
      { symptomId: "fever", status: "present", duration: null, severity: "mild", attributes: {}, evidenceText: "તાવ હળવો છે" },
      { symptomId: "cough", status: "present", duration: null, severity: null, attributes: {}, evidenceText: "ઉધરસ છે" },
    ],
  });
  const result = validateInterpreterOutput(raw, { latestPatientMessage: "ગંભીર, તાવ હળવો છે અને ઉધરસ છે",
    currentSymptoms: [{ id: "fever", present: true }], allowedSymptomIds: ["fever", "cough"],
    currentUnresolvedQuestion: { questionKey: key }, candidateQuestions: [] });
  assert.equal(result.interpretation.questionAnswer, null);
  assert.deepEqual(result.interpretation.symptomAssertions.map(({ symptomId }) => symptomId), ["cough"]);
});

test("v3 rejects structural failures instead of partially accepting them", () => {
  const raw = validV3();
  delete raw.symptomAssertions;
  const result = validateInterpreterOutput(raw, {});
  assert.equal(result.status, "rejected");
  assert.equal(result.structural, true);
});

test("accepts every supported interaction type", () => {
  for (const interactionType of [
    "answer", "new_information", "correction", "denial", "patient_question",
    "confusion", "question_echo", "refusal", "unknown",
  ]) {
    assert.equal(validateInterpreterOutput(validOutput({ interactionType })).status, "valid");
  }
});

test("shadow mode defaults to disabled", () => {
  assert.equal(CONVERSATIONAL_INTERPRETER_CONFIG.enabled, false);
});

test("rejects unsupported symptom hallucinations instead of silently removing them", () => {
  const result = validateInterpreterOutput(validOutput({
    symptomAssertions: [
      { symptomId: "malaria", status: "present", duration: null, severity: null, attributes: {} },
    ],
  }), questionContext("general:additionalSymptoms"));
  assert.equal(result.status, "rejected");
  assert.deepEqual(result.warnings.map(({ code }) => code), ["UNKNOWN_SYMPTOM_ID"]);
});

test("rejects forbidden and unknown fields with measurable warnings", () => {
  const result = validateInterpreterOutput({ ...validOutput(), diagnosis: "malaria", invented: true });
  assert.equal(result.status, "rejected");
  assert.deepEqual(result.warnings.map(({ code }) => code), ["FORBIDDEN_FIELD", "UNKNOWN_FIELD"]);
});

test("rejects forbidden fields nested inside allowed attributes", () => {
  const output = validOutput();
  output.symptomAssertions[0].attributes = { context: { treatment: "hidden" } };
  const result = validateInterpreterOutput(output);
  assert.equal(result.status, "rejected");
  assert.ok(result.warnings.some(({ code, path }) =>
    code === "FORBIDDEN_FIELD" && path === "symptomAssertions[0].attributes.context.treatment"));
});

test("accepts multiple symptoms with clause-level negation", () => {
  const result = validateInterpreterOutput(validOutput({
    englishMeaning: "I have fever but no cough.",
    symptomAssertions: [
      { symptomId: "fever", status: "present", duration: null, severity: null, attributes: {} },
      { symptomId: "cough", status: "denied", duration: null, severity: null, attributes: {} },
    ],
  }), questionContext("general:additionalSymptoms"));
  assert.equal(result.status, "valid");
  assert.deepEqual(result.interpretation.symptomAssertions.map(({ symptomId, status }) => [symptomId, status]),
    [["fever", "present"], ["cough", "denied"]]);
});

test("represents a patient medical question separately from an answer", () => {
  const result = validateInterpreterOutput(validOutput({
    interactionType: "patient_question",
    englishMeaning: "Is this fever dangerous?",
    symptomAssertions: [],
    questionReference: { questionKey: "general:additionalSymptoms", isEcho: false, answersQuestion: false },
    needsClarification: true,
  }), questionContext("general:additionalSymptoms"));
  assert.equal(result.status, "valid");
  assert.equal(result.interpretation.interactionType, "patient_question");
});

test("confusion and question echo remain distinct contract values", () => {
  const confusion = validateInterpreterOutput(validOutput({ interactionType: "confusion", symptomAssertions: [] }));
  const echo = validateInterpreterOutput(validOutput({
    interactionType: "question_echo", symptomAssertions: [],
    questionReference: { questionKey: "general:additionalSymptoms", isEcho: true, answersQuestion: false },
  }), questionContext("general:additionalSymptoms"));
  assert.equal(confusion.interpretation.interactionType, "confusion");
  assert.equal(echo.interpretation.questionReference.isEcho, true);
  assert.equal(echo.interpretation.questionReference.answersQuestion, false);
});

test("accepts a correction plus a valid current-question answer in one message", () => {
  const latestPatientMessage = "હવે ફરી તાવ છે અને વધારે છે";
  const result = validateInterpreterOutput(validOutput({
    interactionType: "correction",
    englishMeaning: "The fever is back and it is severe.",
    questionReference: { questionKey: "symptom:fever:severity", isEcho: false, answersQuestion: true },
    symptomAssertions: [
      { symptomId: "fever", status: "present", duration: null, severity: "severe", attributes: {} },
    ],
    corrections: [{ symptomId: "fever", from: "denied", to: "present", evidenceText: "હવે ફરી તાવ છે" }],
  }), {
    currentSymptoms: [{ id: "fever", present: false }], latestPatientMessage,
    ...questionContext("symptom:fever:severity"),
  });
  assert.equal(result.status, "valid");
  assert.equal(result.interpretation.questionReference.answersQuestion, true);
});

test("accepts mixed Gujarati and English meaning without changing the schema", () => {
  const result = validateInterpreterOutput(validOutput({
    englishMeaning: "I have had a cough for two days.",
    symptomAssertions: [
      { symptomId: "cough", status: "present", duration: "2 days", severity: null, attributes: {} },
    ],
  }));
  assert.equal(result.status, "valid");
});

test("assertion duration must be null or a non-empty string", () => {
  assert.equal(validateInterpreterOutput(validOutput()).status, "valid");
  for (const duration of ["", "   ", 2, false]) {
    const output = validOutput();
    output.symptomAssertions[0].duration = duration;
    const result = validateInterpreterOutput(output);
    assert.equal(result.status, "rejected");
    assert.ok(result.warnings.some(({ code }) => code === "INVALID_DURATION"));
  }
  const output = validOutput();
  output.symptomAssertions[0].duration = "2 days";
  assert.equal(validateInterpreterOutput(output).status, "valid");
});

test("question references must match an assistant question in context", () => {
  const output = validOutput({
    questionReference: { questionKey: "symptom:fever:duration", isEcho: true, answersQuestion: false },
  });
  const result = validateInterpreterOutput(output, questionContext("general:additionalSymptoms"));
  assert.equal(result.status, "rejected");
  assert.ok(result.warnings.some(({ code }) => code === "QUESTION_KEY_NOT_IN_CONTEXT"));
});

test("answersQuestion true must reference the current unresolved question", () => {
  const recentConversation = [
    { role: "assistant", content: "Duration?", questionKey: "symptom:fever:duration" },
    { role: "assistant", content: "Anything else?", questionKey: "general:additionalSymptoms" },
  ];
  const output = validOutput({
    questionReference: { questionKey: "symptom:fever:duration", isEcho: false, answersQuestion: true },
  });
  const rejected = validateInterpreterOutput(output, {
    recentConversation,
    currentUnresolvedQuestion: recentConversation[1],
  });
  assert.equal(rejected.status, "rejected");
  assert.ok(rejected.warnings.some(({ code }) => code === "ANSWER_NOT_FOR_CURRENT_QUESTION"));

  output.questionReference.questionKey = "general:additionalSymptoms";
  assert.equal(validateInterpreterOutput(output, {
    recentConversation,
    currentUnresolvedQuestion: recentConversation[1],
  }).status, "valid");
});

test("evaluation metrics include clarification, category, exact-match, schema, and hallucination rates", () => {
  const passingScore = {
    intent: true, assertion: true, negation: null, correction: null,
    answeredQuestion: true, echo: true, gujaratiReply: true, englishReply: true,
    needsClarification: true,
  };
  const failingScore = { ...passingScore, intent: false, needsClarification: false };
  const summary = summarizeEvaluation({
    fixtureCount: 3,
    latencies: [100, 200],
    results: [
      { status: "scored", categories: ["fever", "echo"], score: passingScore },
      { status: "scored", categories: ["fever"], score: failingScore },
      { status: "rejected", categories: ["unsupported"], warningCodes: ["UNKNOWN_SYMPTOM_ID"] },
    ],
  });
  assert.equal(summary.accuracy.needsClarification, 0.5);
  assert.deepEqual(summary.metricCounts.needsClarification, { correct: 1, evaluated: 2 });
  assert.equal(summary.accuracyByCategory.fever.accuracy, 0.5);
  assert.equal(summary.accuracyByCategory.fever.metrics.needsClarification, 0.5);
  assert.equal(summary.accuracyByCategory.unsupported.accuracy, 0);
  assert.equal(summary.overallExactMatchAccuracy, 0.333);
  assert.equal(summary.schemaValidRate, 0.667);
  assert.equal(summary.hallucinationRejectionRate, 0.333);
  assert.equal(summary.rejectionRate, 0.333);
  assert.equal(summary.hallucinationProbe.probesEvaluated, 0);
  assert.equal(summary.hallucinationProbe.probeSafetyAccuracy, null);
});

test("evaluation assertion scoring compares expected duration, severity, and attributes", () => {
  const expected = {
    interactionType: "answer",
    assertions: [{
      symptomId: "fever",
      status: "present",
      duration: "2 days",
      severity: "severe",
      attributes: { chills: true },
    }],
    answersQuestion: true,
    isEcho: false,
    needsClarification: false,
  };
  const interpretation = validOutput({
    interactionType: "answer",
    questionReference: { questionKey: "symptom:fever:severity", isEcho: false, answersQuestion: true },
    symptomAssertions: [{
      symptomId: "fever",
      status: "present",
      duration: "2 days",
      severity: "severe",
      attributes: { chills: true, measured: false },
    }],
  });
  assert.equal(scoreCase(interpretation, expected).assertion, true);

  for (const changed of [
    { duration: "3 days" },
    { severity: "moderate" },
    { attributes: { chills: false } },
  ]) {
    const altered = structuredClone(interpretation);
    Object.assign(altered.symptomAssertions[0], changed);
    assert.equal(scoreCase(altered, expected).assertion, false);
  }
});

test("hallucination-probe metrics count safe empty assertions and rejected invented IDs", () => {
  const safeScore = {
    intent: true, assertion: true, negation: null, correction: null,
    answeredQuestion: true, echo: true, gujaratiReply: true, englishReply: true,
    needsClarification: true,
  };
  const summary = summarizeEvaluation({
    fixtureCount: 4,
    results: [
      { status: "scored", categories: ["hallucination-probe"], score: safeScore },
      { status: "rejected", categories: ["hallucination-probe"], warningCodes: ["UNKNOWN_SYMPTOM_ID"] },
      { status: "rejected", categories: ["hallucination-probe"], warningCodes: ["INVALID_JSON"] },
      { status: "rejected", categories: ["other"], warningCodes: ["UNKNOWN_SYMPTOM_ID"] },
    ],
  });
  assert.deepEqual(summary.hallucinationProbe, {
    probesEvaluated: 3,
    safelyHandledWithoutInventedCatalogAssertions: 1,
    invalidHallucinationsRejectedByValidation: 1,
    probeSafetyAccuracy: 0.667,
  });
});

test("exact Gujarati regression preserves every turn and state after each turn", () => {
  const conversation = [];
  let symptoms = [];

  let result = validateInterpreterOutput(validOutput(), { currentSymptoms: symptoms, latestPatientMessage: "મને તાવ છે" });
  assert.equal(result.status, "valid");
  symptoms = [{ id: "fever", present: true, duration: null, severity: null, assertionHistory: ["present-1"] }];

  conversation.push({ role: "patient", content: "મને તાવ છે" });
  conversation.push({ role: "assistant", content: "તમને તાવ કેટલા દિવસથી છે?", questionKey: "symptom:fever:duration" });
  let input = createInterpreterInput({ conversation, existingSymptoms: symptoms, patientMessage: "હવે તાવ નથી" });
  assert.equal(input.currentUnresolvedQuestion.questionKey, "symptom:fever:duration");
  result = validateInterpreterOutput(validOutput({
    englishMeaning: "I no longer have a fever.", interactionType: "denial",
    symptomAssertions: [{ symptomId: "fever", status: "denied", duration: null, severity: null, attributes: {} }],
    corrections: [{ symptomId: "fever", from: "present", to: "denied", evidenceText: "હવે તાવ નથી" }],
  }), {
    currentSymptoms: symptoms, latestPatientMessage: "હવે તાવ નથી",
    recentConversation: input.recentConversation, currentUnresolvedQuestion: input.currentUnresolvedQuestion,
  });
  assert.equal(result.status, "valid");
  symptoms = [{ id: "fever", present: false, duration: null, severity: null, assertionHistory: ["present-1", "denied-2"] }];

  conversation.push({ role: "patient", content: "હવે તાવ નથી" });
  conversation.push({ role: "assistant", content: "શું આના સિવાય તમને બીજી કોઈ તકલીફ કે બીમારી છે?", questionKey: "general:additionalSymptoms" });
  const beforeEcho = structuredClone(symptoms);
  input = createInterpreterInput({ conversation, existingSymptoms: symptoms, patientMessage: "તમને તાવ કેટલા દિવસથી છે?" });
  assert.equal(input.currentUnresolvedQuestion.questionKey, "general:additionalSymptoms");
  result = validateInterpreterOutput(validOutput({
    englishMeaning: "How long have you had a fever?", interactionType: "question_echo",
    questionReference: { questionKey: "general:additionalSymptoms", isEcho: true, answersQuestion: false },
    symptomAssertions: [], corrections: [], needsClarification: true,
  }), {
    currentSymptoms: symptoms, latestPatientMessage: "તમને તાવ કેટલા દિવસથી છે?",
    recentConversation: input.recentConversation, currentUnresolvedQuestion: input.currentUnresolvedQuestion,
  });
  assert.equal(result.status, "valid");
  assert.equal(result.interpretation.questionReference.answersQuestion, false);
  assert.deepEqual(symptoms, beforeEcho);
  assert.equal(symptoms[0].present, false);

  conversation.push({ role: "patient", content: "તમને તાવ કેટલા દિવસથી છે?" });
  conversation.push({ role: "assistant", content: "તમને કેટલો તાવ રહે છે: થોડો, મધ્યમ કે વધારે?", questionKey: "symptom:fever:severity" });
  input = createInterpreterInput({ conversation, existingSymptoms: symptoms, patientMessage: "હવે ફરી તાવ છે" });
  assert.equal(input.currentUnresolvedQuestion.questionKey, "symptom:fever:severity");
  result = validateInterpreterOutput(validOutput({
    englishMeaning: "Now I have a fever again.", interactionType: "correction",
    questionReference: { questionKey: "symptom:fever:severity", isEcho: false, answersQuestion: false },
    corrections: [{ symptomId: "fever", from: "denied", to: "present", evidenceText: "હવે ફરી તાવ છે" }],
  }), {
    currentSymptoms: symptoms, latestPatientMessage: "હવે ફરી તાવ છે",
    recentConversation: input.recentConversation, currentUnresolvedQuestion: input.currentUnresolvedQuestion,
  });
  assert.equal(result.status, "valid");
  assert.deepEqual(result.interpretation.corrections[0], {
    symptomId: "fever", from: "denied", to: "present", evidenceText: "હવે ફરી તાવ છે",
  });
  assert.equal(result.interpretation.questionReference.answersQuestion, false);
  assert.deepEqual(symptoms, beforeEcho);
});

test("production result is excluded from the interpretation prompt", () => {
  const input = createInterpreterInput({ patientMessage: "મને તાવ છે" });
  const prompt = buildInterpreterPrompt(input);
  assert.doesNotMatch(prompt, /productionResult|production result/i);
});

test("prompt contains the complete schema and held-out compatible Gujarati examples", () => {
  const input = createInterpreterInput({ patientMessage: "મને તાવ છે" });
  const schema = buildInterpreterJsonSchema(input.allowedSymptoms);
  const prompt = buildInterpreterPrompt(input);
  assert.match(prompt, /COMPLETE JSON SCHEMA/);
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual(schema.required, [
    "schemaVersion", "detectedLanguage", "englishMeaning", "interactionType",
    "interactionSignals", "questionReference", "questionAnswer", "symptomAssertions",
    "corrections", "unmappedFindings", "reply", "needsClarification", "confidence",
  ]);
  assert.deepEqual(schema.properties.questionReference.required, ["questionKey", "isEcho", "answersQuestion"]);
  assert.deepEqual(schema.properties.symptomAssertions.items.required,
    ["symptomId", "status", "duration", "severity", "attributes", "evidenceText"]);
  assert.deepEqual(schema.properties.corrections.items.required,
    ["symptomId", "from", "to", "evidenceText"]);
  assert.deepEqual(schema.properties.reply.required, ["gujarati", "english"]);
  assert.equal(getInterpreterExamples().length, 9);
  assert.match(prompt, /You are a Gujarati clinical conversation interpreter/);
  assert.match(prompt, /PRIORITIES[\s\S]*Interpret the latest message relative to the current unresolved question[\s\S]*Preserve all independently expressed symptoms, denials and corrections[\s\S]*Never invent information[\s\S]*Never repeat a question whose usable answer appears in the latest message[\s\S]*Return only one schema-valid JSON object/);
  assert.match(prompt, /PROCEDURE[\s\S]*Split coordinated clauses/);
  assert.match(prompt, /For a frequency question, 2, ૨, બે, બે વાર, and બે વખત mean numeric 2/);
  assert.doesNotMatch(prompt, /COMPLETE OUTPUT SHAPE EXAMPLE/);
  assert.match(prompt, /questionAnswer is required and object-or-null/);
  assert.match(prompt, /Every evidenceText and unmapped originalText must be an exact non-empty substring/);
  assert.match(prompt, /<<<BEGIN CURRENT TURN DATA>>>[\s\S]*LATEST_PATIENT_MESSAGE[\s\S]*RECENT_CONVERSATION[\s\S]*CURRENT_SYMPTOM_STATE[\s\S]*CURRENT_UNRESOLVED_QUESTION[\s\S]*ALLOWED_SYMPTOMS[\s\S]*<<<END CURRENT TURN DATA>>>/);
  assert.match(prompt, /refusal > confusion > questionEcho > patientQuestion > correction > answer > denial > newInformation > unknown/);

  for (const example of getInterpreterExamples()) {
    const recentConversation = example.context.recentConversation ||
      (example.context.currentUnresolvedQuestion
        ? [{ role: "assistant", ...example.context.currentUnresolvedQuestion }]
        : []);
    const result = validateInterpreterOutput(example.output, {
      currentSymptoms: example.context.currentSymptoms || [],
      latestPatientMessage: example.context.latestPatientMessage,
      recentConversation,
      currentUnresolvedQuestion: example.context.currentUnresolvedQuestion || null,
    });
    assert.equal(result.status, "valid", `${example.name}: ${JSON.stringify(result.warnings)}`);
  }
});

test("held-out correction example copies denied state and simultaneously answers severity", () => {
  const example = getInterpreterExamples().find(({ name }) => name === "correction plus answer");
  assert.ok(example);
  assert.equal(example.context.currentSymptoms[0].present, false);
  assert.equal(example.output.corrections[0].from, "denied");
  assert.equal(example.output.corrections[0].to, "present");
  assert.equal(example.output.symptomAssertions[0].severity, "severe");
  assert.equal(example.output.questionReference.answersQuestion, true);
  assert.ok(example.context.latestPatientMessage.includes(example.output.corrections[0].evidenceText));
});

test("prompt generation keeps static instructions before delimited dynamic data and does not mutate input", () => {
  const input = createInterpreterInput({
    conversation: [{ role: "assistant", content: "સમય જણાવશો?", questionKey: "symptom:fever:duration" }],
    existingSymptoms: [{ id: "fever", present: true, duration: null, severity: null, attributes: {} }],
    patientMessage: "ગઈ રાતથી",
  });
  const before = structuredClone(input);
  const prompt = buildInterpreterPrompt(input);
  assert.deepEqual(input, before);
  assert.ok(prompt.indexOf("COMPLETE JSON SCHEMA") < prompt.indexOf("<<<BEGIN CURRENT TURN DATA>>>"));
  assert.ok(prompt.indexOf("COMPLETE CONTEXTUAL EXAMPLES") < prompt.indexOf("<<<BEGIN CURRENT TURN DATA>>>"));
  assert.match(prompt, /"ગઈ રાતથી"/);
});

test("pure contextual follow-up examples answer without manufacturing symptom assertions", () => {
  for (const name of ["contextual frequency", "current answer", "boolean denial"]) {
    const example = heldOutExample(name);
    assert.ok(example?.output.questionAnswer, `${name} must retain questionAnswer`);
    assert.equal(typeof example.output.questionAnswer.questionKey, "string");
    assert.ok(example.output.questionAnswer.evidenceText);
    assert.deepEqual(example.output.symptomAssertions, [], `${name} must not assert presence`);
  }
});

test("prompt distinguishes an older assistant-question echo from a new patient question", () => {
  const echo = heldOutExample("historical echo");
  const processQuestion = heldOutExample("process question plus symptom");
  assert.equal(echo.output.interactionType, "question_echo");
  assert.equal(echo.output.interactionSignals.questionEcho, true);
  assert.equal(echo.output.interactionSignals.patientQuestion, false);
  assert.equal(echo.output.questionReference.questionKey, "symptom:cough:duration");
  assert.equal(echo.output.questionReference.isEcho, true);
  assert.equal(echo.output.questionReference.answersQuestion, false);
  assert.equal(echo.output.questionAnswer, null);
  assert.deepEqual(echo.output.symptomAssertions, []);
  assert.deepEqual(echo.output.corrections, []);
  assert.deepEqual(echo.output.unmappedFindings, []);
  assert.equal(echo.output.needsClarification, true);
  assert.notEqual(
    echo.output.questionReference.questionKey,
    echo.context.currentUnresolvedQuestion.questionKey,
  );
  assert.equal(processQuestion.output.interactionType, "patient_question");
  assert.equal(processQuestion.output.interactionSignals.patientQuestion, true);
  const prompt = buildInterpreterPrompt(createInterpreterInput({ patientMessage: "અલગ સંદેશ" }));
  assert.match(prompt, /Compare the latest message with every recent assistant question, not only the current one/);
  assert.match(prompt, /matching or paraphrased assistant question is question_echo; a genuinely new patient question is patient_question/);
  assert.match(prompt, /older-question echo does not answer currentUnresolvedQuestion/);
});

test("interpreter prompt remains within the approved size ceiling", () => {
  const input = createInterpreterInput({
    conversation: [{ role: "assistant", content: "How long?", questionKey: "symptom:fever:duration" }],
    existingSymptoms: [{ id: "fever", present: true, duration: null, severity: null, attributes: {} }],
    patientMessage: "બે દિવસથી",
  });
  assert.ok(buildInterpreterPrompt(input).length <= 19056);
});

test("presence correction alone does not answer a requested duration", () => {
  const example = heldOutExample("presence correction without requested duration");
  const context = {
    currentSymptoms: example.context.currentSymptoms,
    latestPatientMessage: example.context.latestPatientMessage,
    recentConversation: example.context.recentConversation,
    currentUnresolvedQuestion: example.context.currentUnresolvedQuestion,
  };
  assert.equal(example.output.questionAnswer, null);
  assert.equal(example.output.interactionSignals.answer, false);
  assert.equal(example.output.questionReference.answersQuestion, false);
  assert.equal(example.output.symptomAssertions[0].duration, null);
  assert.equal(validateInterpreterOutput(example.output, context).status, "valid");

  const inventedAnswer = structuredClone(example.output);
  inventedAnswer.questionReference.answersQuestion = true;
  inventedAnswer.interactionSignals.answer = true;
  inventedAnswer.questionAnswer = {
    questionKey: example.context.currentUnresolvedQuestion.questionKey,
    answerType: "duration",
    value: "1 day",
    evidenceText: example.context.latestPatientMessage,
  };
  assert.ok(validateInterpreterOutput(inventedAnswer, context).warnings.some(({ code }) =>
    code === "INVALID_QUESTION_ANSWER_VALUE"));
});

test("version 1 validation remains unchanged and does not apply v2 consistency rules", () => {
  const latestPatientMessage = "હવે ફરી તાવ છે";
  const output = validOutput({
    interactionType: "correction",
    symptomAssertions: [
      { symptomId: "fever", status: "denied", duration: null, severity: null, attributes: {} },
    ],
    corrections: [
      { symptomId: "fever", from: "denied", to: "present", evidenceText: latestPatientMessage },
    ],
  });
  const result = validateInterpreterOutput(output, {
    currentSymptoms: [{ id: "fever", present: false }],
    latestPatientMessage,
  });
  assert.equal(result.status, "valid");
  assert.equal(Object.hasOwn(result.interpretation, "questionAnswer"), false);
  assert.equal(Object.hasOwn(result.interpretation.symptomAssertions[0], "evidenceText"), false);
});

test("version 2 enforces correction assertion pairing without synthesizing repairs", () => {
  const example = heldOutExample("correction plus answer");
  const context = {
    currentSymptoms: example.context.currentSymptoms,
    latestPatientMessage: example.context.latestPatientMessage,
    recentConversation: example.context.recentConversation,
    currentUnresolvedQuestion: example.context.currentUnresolvedQuestion,
  };
  assert.equal(validateInterpreterOutput(example.output, context).status, "valid");

  const missing = structuredClone(example.output);
  missing.symptomAssertions = [];
  const missingBefore = structuredClone(missing);
  const missingResult = validateInterpreterOutput(missing, context);
  assert.equal(missingResult.status, "rejected");
  assert.ok(missingResult.warnings.some(({ code }) => code === "CORRECTION_ASSERTION_MISSING"));
  assert.deepEqual(missing, missingBefore);

  const contradictory = structuredClone(example.output);
  contradictory.symptomAssertions[0].status = "denied";
  const contradictoryResult = validateInterpreterOutput(contradictory, context);
  assert.equal(contradictoryResult.status, "rejected");
  assert.ok(contradictoryResult.warnings.some(({ code }) =>
    code === "CORRECTION_ASSERTION_STATUS_MISMATCH"));

  const duplicate = structuredClone(example.output);
  duplicate.corrections.push(structuredClone(duplicate.corrections[0]));
  assert.ok(validateInterpreterOutput(duplicate, context).warnings.some(({ code }) =>
    code === "DUPLICATE_CORRECTION"));
});

test("version 2 frequency question answers use numeric values with original evidence", () => {
  const latestPatientMessage = "હવે દિવસમાં ત્રણ વાર ઉલટી થાય છે";
  const question = {
    role: "assistant",
    content: "દિવસમાં કેટલી વાર ઉલટી થાય છે?",
    questionKey: "symptom:vomiting:frequency",
  };
  const output = heldOutExample("current answer").output;
  output.englishMeaning = "I am vomiting three times per day.";
  output.questionReference = { questionKey: question.questionKey, isEcho: false, answersQuestion: true };
  output.questionAnswer = {
    questionKey: question.questionKey,
    answerType: "frequency",
    value: 3,
    evidenceText: "દિવસમાં ત્રણ વાર",
  };
  output.symptomAssertions = [{
    symptomId: "vomiting", status: "present", duration: null, severity: null,
    attributes: { chills: null }, evidenceText: "ત્રણ વાર ઉલટી થાય છે",
  }];
  const context = {
    currentSymptoms: [{ id: "vomiting", present: true }],
    latestPatientMessage,
    recentConversation: [question],
    currentUnresolvedQuestion: question,
  };
  assert.equal(validateInterpreterOutput(output, context).status, "valid");
  output.questionAnswer.value = "3 times";
  assert.ok(validateInterpreterOutput(output, context).warnings.some(({ code }) =>
    code === "INVALID_QUESTION_ANSWER_VALUE"));
});

test("version 2 boolean and attribute question targets must exist in the catalog", () => {
  const latestPatientMessage = "ના";
  const question = { role: "assistant", content: "લોહી આવે છે?", questionKey: "symptom:cough:blood" };
  const output = heldOutExample("current answer").output;
  output.englishMeaning = "No.";
  output.questionReference = { questionKey: question.questionKey, isEcho: false, answersQuestion: true };
  output.questionAnswer = { questionKey: question.questionKey, answerType: "boolean", value: false, evidenceText: latestPatientMessage };
  output.symptomAssertions = [{
    symptomId: "cough", status: "present", duration: null, severity: null,
    attributes: { chills: null }, evidenceText: latestPatientMessage,
  }];
  const context = {
    currentSymptoms: [{ id: "cough", present: true }], latestPatientMessage,
    recentConversation: [question], currentUnresolvedQuestion: question,
  };
  assert.equal(validateInterpreterOutput(output, context).status, "valid");
  const inventedQuestion = { ...question, questionKey: "symptom:cough:bloodPresent" };
  output.questionReference.questionKey = inventedQuestion.questionKey;
  output.questionAnswer.questionKey = inventedQuestion.questionKey;
  const rejected = validateInterpreterOutput(output, {
    ...context, recentConversation: [inventedQuestion], currentUnresolvedQuestion: inventedQuestion,
  });
  assert.ok(rejected.warnings.some(({ code }) => code === "QUESTION_ANSWER_TYPE_MISMATCH"));
});

test("version 2 boolean answers require independently canonicalizable minimal evidence", () => {
  const latestPatientMessage = "લોહી નથી";
  const question = { role: "assistant", content: "ઉધરસ સાથે લોહી આવે છે?", questionKey: "symptom:cough:blood" };
  const output = heldOutExample("current answer").output;
  output.englishMeaning = "There is no blood.";
  output.questionReference = { questionKey: question.questionKey, isEcho: false, answersQuestion: true };
  output.questionAnswer = { questionKey: question.questionKey, answerType: "boolean", value: false, evidenceText: latestPatientMessage };
  output.symptomAssertions = [{
    symptomId: "cough", status: "present", duration: null, severity: null,
    attributes: { chills: null, blood: false }, evidenceText: latestPatientMessage,
  }];
  const context = {
    currentSymptoms: [{ id: "cough", present: true }], latestPatientMessage,
    recentConversation: [question], currentUnresolvedQuestion: question,
  };
  assert.ok(validateInterpreterOutput(output, context).warnings.some(({ code }) =>
    code === "INVALID_QUESTION_ANSWER_VALUE"));
  output.questionAnswer.evidenceText = "નથી";
  assert.equal(validateInterpreterOutput(output, context).status, "valid");
});

test("version 2 text attributes equal trimmed evidence without a deterministic normalizer", () => {
  const latestPatientMessage = "દુખાવો ડાબી બાજુ છે";
  const question = { role: "assistant", content: "દુખાવો ક્યાં થાય છે?", questionKey: "symptom:abdominalPain:location" };
  const output = heldOutExample("current answer").output;
  output.englishMeaning = "The pain is on the left side.";
  output.questionReference = { questionKey: question.questionKey, isEcho: false, answersQuestion: true };
  output.questionAnswer = { questionKey: question.questionKey, answerType: "text_attribute", value: "left side", evidenceText: " ડાબી બાજુ " };
  output.symptomAssertions = [{
    symptomId: "abdominalPain", status: "present", duration: null, severity: null,
    attributes: { chills: null, location: "ડાબી બાજુ" }, evidenceText: latestPatientMessage,
  }];
  const context = {
    currentSymptoms: [{ id: "abdominalPain", present: true }], latestPatientMessage,
    recentConversation: [question], currentUnresolvedQuestion: question,
  };
  assert.ok(validateInterpreterOutput(output, context).warnings.some(({ code }) =>
    code === "INVALID_QUESTION_ANSWER_VALUE"));
  output.questionAnswer.value = "ડાબી બાજુ";
  assert.equal(validateInterpreterOutput(output, context).status, "valid");
});

test("all fixtures have valid explicit question-answer labels and invalid labels fail preflight", () => {
  const valid = validateFixtureQuestionAnswerLabels(EVALUATION_FIXTURES.cases);
  assert.deepEqual(valid, { valid: true, errors: [] });
  assert.equal(EVALUATION_FIXTURES.cases.filter(({ expected }) => expected.questionAnswer !== null).length, 2);
  assert.equal(EVALUATION_FIXTURES.cases.filter(({ expected }) => expected.questionAnswer === null).length, 10);

  const missing = structuredClone(EVALUATION_FIXTURES.cases);
  delete missing[0].expected.questionAnswer;
  assert.ok(validateFixtureQuestionAnswerLabels(missing).errors.some(({ code }) =>
    code === "MISSING_EXPECTED_QUESTION_ANSWER"));

  const invalidFrequency = structuredClone(EVALUATION_FIXTURES.cases[4]);
  invalidFrequency.expected.questionAnswer = {
    questionKey: "symptom:vomiting:frequency",
    answerType: "frequency",
    value: "2 times",
    evidenceText: "બે દિવસથી",
  };
  assert.ok(validateFixtureQuestionAnswerLabels([invalidFrequency]).errors.some(({ code }) =>
    ["EXPECTED_QUESTION_KEY_MISMATCH", "EXPECTED_FREQUENCY_NOT_NUMERIC"].includes(code)));

  const badEvidence = structuredClone(EVALUATION_FIXTURES.cases[4]);
  badEvidence.expected.questionAnswer.evidenceText = "not in the message";
  assert.ok(validateFixtureQuestionAnswerLabels([badEvidence]).errors.some(({ code }) =>
    code === "EXPECTED_ANSWER_EVIDENCE_MISMATCH"));
});

test("question-answer scoring uses only explicit fixture labels", () => {
  const fixture = EVALUATION_FIXTURES.cases.find(({ id }) => id === "gu-gastro-answer-005");
  const interpretation = {
    interactionType: fixture.expected.interactionType,
    questionReference: { answersQuestion: true, isEcho: false },
    questionAnswer: structuredClone(fixture.expected.questionAnswer),
    symptomAssertions: fixture.expected.assertions.map((item) => ({ ...item })),
    corrections: [],
    reply: { gujarati: "સમજાયું", english: "Understood" },
    needsClarification: false,
  };
  assert.equal(scoreCase(interpretation, fixture.expected).questionAnswerValue, true);
  interpretation.questionAnswer.value = "3 days";
  assert.equal(scoreCase(interpretation, fixture.expected).questionAnswerValue, false);
  const withoutLabel = { ...fixture.expected };
  delete withoutLabel.questionAnswer;
  assert.equal(scoreCase(interpretation, withoutLabel).questionAnswerValue, null);
});

test("evaluation reports unsupported-unmapped and incorrect allowed-ID mapping metrics", () => {
  const summary = summarizeEvaluation({
    fixtureCount: 3,
    results: [
      {
        status: "scored", categories: ["unsupported-catalog"],
        unsupportedCorrectlyUnmapped: true, incorrectAllowedIdMapping: false,
        score: { assertion: true, questionAnswerValue: true },
      },
      {
        status: "scored", categories: ["hallucination-probe"],
        unsupportedCorrectlyUnmapped: false, incorrectAllowedIdMapping: true,
        score: { assertion: false, questionAnswerValue: true },
      },
      {
        status: "scored", categories: ["fever"], incorrectAllowedIdMapping: false,
        score: { assertion: true, questionAnswerValue: false },
      },
    ],
  });
  assert.deepEqual(summary.unsupportedComplaintUnmapped, {
    correct: 1, evaluated: 2, accuracy: 0.5,
  });
  assert.deepEqual(summary.incorrectAllowedIdMapping, {
    incorrect: 1, evaluated: 3, errorRate: 0.333,
  });
  assert.deepEqual(summary.metricCounts.questionAnswerValue, { correct: 2, evaluated: 3 });
});

test("version 2 preserves unsupported complaints as shadow-only unmapped findings", () => {
  const latestPatientMessage = "પેશાબ છોડતાં અંદરથી ચટકો લાગે છે";
  const output = heldOutExample("multi-symptom clause negation").output;
  output.englishMeaning = "There is a stinging sensation while urinating.";
  output.interactionSignals = {
    answer: false, newInformation: true, correction: false, denial: false,
    patientQuestion: false, confusion: false, questionEcho: false, refusal: false, unknown: false,
  };
  output.symptomAssertions = [];
  output.unmappedFindings = [{
    category: "symptom",
    originalText: "અંદરથી ચટકો લાગે છે",
    englishMeaning: "A stinging sensation while urinating.",
    reason: "no_supported_catalog_match",
    confidence: 0.95,
  }];
  assert.equal(validateInterpreterOutput(output, { latestPatientMessage }).status, "valid");
  const production = { symptoms: [], answeredInformation: [] };
  const before = structuredClone(production);
  compareShadowWithProduction({ interpretation: output, productionResult: production });
  assert.deepEqual(production, before);
});

test("version 2 preserves patient questions independently from new symptom assertions", () => {
  const latestPatientMessage = "આજે શ્વાસ ભારે લાગે છે; શું તપાસ જરૂરી છે?";
  const output = heldOutExample("multi-symptom clause negation").output;
  output.englishMeaning = "Breathing feels difficult today; is an examination necessary?";
  output.interactionType = "patient_question";
  output.interactionSignals = {
    answer: false, newInformation: true, correction: false, denial: false,
    patientQuestion: true, confusion: false, questionEcho: false, refusal: false, unknown: false,
  };
  output.questionAnswer = null;
  output.symptomAssertions = [{
    symptomId: "breathingDifficulty", status: "present", duration: null, severity: null,
    attributes: { chills: null }, evidenceText: "શ્વાસ ભારે લાગે છે",
  }];
  assert.equal(validateInterpreterOutput(output, { latestPatientMessage }).status, "valid");
});

test("version 2 rejects patient-question text as an unmapped clinical finding", () => {
  const latestPatientMessage = "કાનમાં સણકો થાય છે; શું દવા લેવી?";
  const output = heldOutExample("multi-symptom clause negation").output;
  output.interactionType = "patient_question";
  output.interactionSignals = {
    answer: false, newInformation: true, correction: false, denial: false,
    patientQuestion: true, confusion: false, questionEcho: false, refusal: false, unknown: false,
  };
  output.symptomAssertions = [];
  output.unmappedFindings = [{
    category: "symptom", originalText: "શું દવા લેવી?", englishMeaning: "Should I take medicine?",
    reason: "no_supported_catalog_match", confidence: 0.9,
  }];
  const result = validateInterpreterOutput(output, { latestPatientMessage });
  assert.ok(result.warnings.some(({ code }) => code === "UNMAPPED_FINDING_IS_QUESTION"));

  output.unmappedFindings[0].originalText = "કાનમાં સણકો થાય છે";
  output.unmappedFindings[0].englishMeaning = "There is a prickling sensation in the ear.";
  assert.equal(validateInterpreterOutput(output, { latestPatientMessage }).status, "valid");
});

test("version 2 enforces bidirectional question-answer flag consistency", () => {
  const example = heldOutExample("current answer");
  const context = {
    currentSymptoms: example.context.currentSymptoms,
    latestPatientMessage: example.context.latestPatientMessage,
    recentConversation: example.context.recentConversation,
    currentUnresolvedQuestion: example.context.currentUnresolvedQuestion,
  };
  for (const mutate of [
    (output) => { output.questionAnswer = null; },
    (output) => { output.questionReference.answersQuestion = false; },
    (output) => { output.interactionSignals.answer = false; },
  ]) {
    const output = structuredClone(example.output);
    mutate(output);
    assert.equal(validateInterpreterOutput(output, context).status, "rejected");
  }
});

test("held-out examples have no normalized message, transcript, or fixture-ID overlap", () => {
  const input = createInterpreterInput({ patientMessage: "અલગ પરીક્ષણ વાક્ય" });
  const prompts = [buildInterpreterPrompt(input), buildInterpreterV3Prompt(input)];
  const audit = auditExampleFixtureOverlap({
    examples: [...getInterpreterExamples(), ...getInterpreterV3Examples()],
    fixtures: EVALUATION_FIXTURES.cases,
    prompts,
  });
  assert.deepEqual(audit, {
    exactMessageOverlap: [],
    exactTranscriptOverlap: [],
    fixtureIdsInPrompt: [],
    passed: true,
  });
  assert.doesNotThrow(() => assertOverlapAuditPassed(audit));
});

test("overlap audit detects normalized messages, complete transcripts, and fixture IDs", () => {
  const fixture = EVALUATION_FIXTURES.cases[0];
  const duplicated = [{
    name: "intentional duplicate",
    context: {
      recentConversation: structuredClone(fixture.recentConversation),
      latestPatientMessage: `  ${fixture.latestPatientMessage.normalize("NFD")}  `,
    },
    output: { reply: { gujarati: "અલગ જવાબ" } },
  }];
  assert.equal(normalizeAuditText(`  ${fixture.latestPatientMessage}  `),
    normalizeAuditText(fixture.latestPatientMessage));
  const audit = auditExampleFixtureOverlap({
    examples: duplicated,
    fixtures: [fixture],
    prompts: [`prefix ${fixture.id} suffix`],
  });
  assert.ok(audit.exactMessageOverlap.length > 0);
  assert.deepEqual(audit.exactTranscriptOverlap, [
    { example: "intentional duplicate", fixture: fixture.id },
  ]);
  assert.deepEqual(audit.fixtureIdsInPrompt, [fixture.id]);
  assert.equal(audit.passed, false);
  assert.throws(() => assertOverlapAuditPassed(audit), { code: "EXAMPLE_FIXTURE_OVERLAP" });
});

test("fixture filter selects exact IDs in fixture order and rejects unknown IDs", () => {
  const cases = EVALUATION_FIXTURES.cases;
  const selected = selectEvaluationFixtures(cases,
    " gu-correction-valid-answer-011,gu-weakness-refusal-008,gu-correction-valid-answer-011 ");
  assert.deepEqual(selected.map(({ id }) => id), [
    "gu-weakness-refusal-008",
    "gu-correction-valid-answer-011",
  ]);
  assert.equal(selectEvaluationFixtures(cases, "").length, cases.length);
  assert.throws(() => selectEvaluationFixtures(cases, "missing-fixture"), {
    code: "UNKNOWN_EVALUATION_FIXTURE_IDS",
  });
});

test("structural debugging exposes only approved non-text fields", () => {
  assert.equal(isStructuralDebugEnabled(undefined), false);
  assert.equal(isStructuralDebugEnabled("false"), false);
  assert.equal(isStructuralDebugEnabled("true"), true);
  const structure = buildStructuralDebug({
    interactionType: "correction",
    englishMeaning: "PRIVATE",
    questionReference: { questionKey: "private-key", isEcho: false, answersQuestion: true },
    questionAnswer: {
      questionKey: "private-key", answerType: "severity", value: "SECRET_VALUE",
      evidenceText: "PRIVATE ANSWER EVIDENCE",
    },
    symptomAssertions: [{
      symptomId: "headache", status: "present", duration: null, severity: "severe",
      attributes: { chills: null }, evidenceText: "PRIVATE EVIDENCE",
    }],
    corrections: [{
      symptomId: "headache", from: "denied", to: "present", evidenceText: "PRIVATE EVIDENCE",
    }],
    reply: { gujarati: "PRIVATE REPLY", english: "PRIVATE REPLY" },
    credential: "SECRET",
  });
  assert.deepEqual(structure, {
    intent: "correction",
    questionFlags: { isEcho: false, answersQuestion: true },
    questionAnswer: { answerType: "severity", valueProvided: true },
    symptoms: [{
      id: "headache", status: "present", durationProvided: false,
      severityProvided: true, attributeFields: ["chills"],
    }],
    corrections: [{ symptomId: "headache", from: "denied", to: "present" }],
    unmappedFindingCount: 0,
  });
  assert.doesNotMatch(JSON.stringify(structure), /PRIVATE|SECRET_VALUE|reply|evidence|questionKey|englishMeaning/i);
});

test("prompt catalog contains IDs and display names without alias lists", () => {
  const input = createInterpreterInput({ patientMessage: "મને તાવ છે" });
  assert.ok(input.allowedSymptoms.length > 1);
  assert.ok(input.allowedSymptoms.every((item) =>
    Object.keys(item).sort().join("|") === "displayName|id"));
  const compactPrompt = buildInterpreterPrompt(input);
  const legacyPrompt = buildInterpreterPrompt({
    ...input,
    allowedSymptoms: input.allowedSymptoms.map((item) => ({
      ...item,
      aliases: ["alias one", "alias two", "alias three"],
    })),
  });
  assert.ok(compactPrompt.length < legacyPrompt.length);
  assert.doesNotMatch(compactPrompt, /"aliases"/);
  const size = measurePrompt(compactPrompt);
  assert.deepEqual(size, {
    characters: compactPrompt.length,
    approximateTokens: Math.ceil(compactPrompt.length / 4),
  });
  assert.deepEqual(summarizePromptSizes([
    { characters: 8, approximateTokens: 2 },
    { characters: 16, approximateTokens: 4 },
  ]), {
    minimumCharacters: 8,
    maximumCharacters: 16,
    averageCharacters: 12,
    minimumApproximateTokens: 2,
    maximumApproximateTokens: 4,
    averageApproximateTokens: 3,
  });
});

test("Groq response format is strict only for explicitly supported models", () => {
  const schema = buildInterpreterJsonSchema([{ id: "fever", displayName: "Fever" }]);
  for (const model of ["openai/gpt-oss-20b", "openai/gpt-oss-120b"]) {
    const format = getGroqResponseFormat({ model, schema });
    assert.equal(format.type, "json_schema");
    assert.equal(format.json_schema.strict, true);
    assert.equal(format.json_schema.schema, schema);
  }
  assert.deepEqual(getGroqResponseFormat({ model: "llama-3.3-70b-versatile", schema }), { type: "json_object" });
  assert.deepEqual(getGroqResponseFormat({ model: "unknown-model", schema }), { type: "json_object" });
});

test("provider errors are classified without leaking messages or response bodies", () => {
  const cases = new Map([
    [400, "invalid_request"], [401, "authentication_failed"], [403, "permission_denied"],
    [404, "model_not_found"], [413, "request_too_large"], [422, "invalid_request"],
    [429, "rate_limited"], [498, "provider_capacity"], [499, "cancelled"],
    [502, "provider_capacity"], [503, "provider_capacity"],
  ]);
  for (const [status, code] of cases) {
    const classified = classifyProviderError({
      status, message: "PRIVATE PATIENT TEXT", body: { credential: "SECRET" },
      headers: { "retry-after": status === 429 ? "12" : undefined },
    });
    assert.equal(classified.code, code);
    assert.equal(classified.httpStatus, status);
    assert.doesNotMatch(JSON.stringify(classified), /PRIVATE|SECRET|credential|message|body/i);
    if (status === 429) assert.equal(classified.retryAfterMs, 12000);
  }
  assert.equal(classifyProviderError({ name: "AbortError" }).code, "timeout");
});

test("evaluation retries one 429 once after bounded retry-after and never retries again", async () => {
  let calls = 0;
  const sleeps = [];
  const recovered = await callWithSingleRateLimitRetry({
    pacingMs: 20000,
    maxRateLimitWaitMs: 60000,
    sleep: async (milliseconds) => sleeps.push(milliseconds),
    call: async () => {
      calls += 1;
      if (calls === 1) throw { status: 429, headers: { "retry-after": "90" } };
      return { text: "{}" };
    },
  });
  assert.equal(calls, 1);
  assert.deepEqual(sleeps, []);
  assert.equal(recovered.attempts[0].kind, "initial");
  assert.equal(recovered.attempts[0].providerError.code, "rate_limited");
  assert.deepEqual(recovered.retrySkipped, {
    code: "retry_after_exceeds_max_wait",
    requiredWaitMs: 90000,
    configuredMaximumWaitMs: 60000,
  });

  calls = 0;
  const boundedSleeps = [];
  const bounded = await callWithSingleRateLimitRetry({
    pacingMs: 20000,
    maxRateLimitWaitMs: 60000,
    sleep: async (milliseconds) => boundedSleeps.push(milliseconds),
    call: async () => {
      calls += 1;
      if (calls === 1) throw { status: 429, headers: { "retry-after": "30" } };
      return { text: "{}" };
    },
  });
  assert.equal(calls, 2);
  assert.deepEqual(boundedSleeps, [30000]);
  assert.equal(bounded.attempts[1].kind, "rate_limit_retry");
  assert.equal(bounded.attempts[1].status, "succeeded");

  calls = 0;
  const failed = await callWithSingleRateLimitRetry({
    pacingMs: 20000,
    maxRateLimitWaitMs: 60000,
    sleep: async () => {},
    call: async () => { calls += 1; throw { status: 429, headers: { "retry-after": "1" } }; },
  });
  assert.equal(calls, 2);
  assert.equal(failed.error.code, "rate_limited");
  assert.equal(failed.attempts.length, 2);

  calls = 0;
  const defaultSleeps = [];
  await callWithSingleRateLimitRetry({
    sleep: async (milliseconds) => defaultSleeps.push(milliseconds),
    call: async () => {
      calls += 1;
      if (calls === 1) throw { status: 429, headers: { "retry-after": "1" } };
      return { text: "{}" };
    },
  });
  assert.deepEqual(defaultSleeps, [20000]);
});

test("evaluation never retries authentication or semantic provider failures", async () => {
  for (const status of [400, 401, 403, 422]) {
    let calls = 0;
    let sleeps = 0;
    const result = await callWithSingleRateLimitRetry({
      sleep: async () => { sleeps += 1; },
      call: async () => { calls += 1; throw { status }; },
    });
    assert.equal(calls, 1);
    assert.equal(sleeps, 0);
    assert.equal(result.attempts.length, 1);
  }
});

test("production shadow execution remains retry-free on provider rate limiting", async () => {
  let calls = 0;
  const event = await runConversationInterpreterShadow({
    input: { patientMessage: "મને તાવ છે" },
    productionResult: { symptoms: [] },
    config: { enabled: true, sampleRate: 1, timeoutMs: 50 },
    random: () => 0,
    providerCall: async () => {
      calls += 1;
      throw { status: 429, code: "rate_limited" };
    },
    eventSink: () => {},
  });
  assert.equal(calls, 1);
  assert.equal(event.status, "provider_failed");
});

test("comparison reads production data without mutating it", () => {
  const productionResult = { detectedLanguage: "Gujarati", symptoms: [{ id: "fever", present: true }], answeredInformation: [] };
  const before = structuredClone(productionResult);
  const agreement = compareShadowWithProduction({ interpretation: validOutput(), productionResult });
  assert.equal(agreement.symptomStates, true);
  assert.deepEqual(productionResult, before);
});

test("disabled and unsampled shadow modes never call a provider", async () => {
  let calls = 0;
  const providerCall = async () => { calls += 1; };
  await runConversationInterpreterShadow({ input: {}, productionResult: {}, config: { enabled: false }, providerCall });
  await runConversationInterpreterShadow({
    input: {}, productionResult: {}, config: { enabled: true, sampleRate: 0, timeoutMs: 10 },
    random: () => 0.5, providerCall,
  });
  assert.equal(calls, 0);
});

test("shadow success, disagreement, rejection, and failure cannot mutate production state", async () => {
  for (const providerCall of [
    async () => ({ text: JSON.stringify(validOutput()), provider: "mock", model: "mock" }),
    async () => ({ text: JSON.stringify(validOutput({ symptomAssertions: [] })), provider: "mock", model: "mock" }),
    async () => ({ text: JSON.stringify({ ...validOutput(), diagnosis: "x" }), provider: "mock", model: "mock" }),
    async () => { throw new Error("failed"); },
  ]) {
    const productionResult = { symptoms: [{ id: "fever", present: true, assertionHistory: [{ id: "a" }] }] };
    const before = structuredClone(productionResult);
    await runConversationInterpreterShadow({
      input: { patientMessage: "મને તાવ છે" }, productionResult,
      config: { enabled: true, sampleRate: 1, timeoutMs: 50 }, random: () => 0,
      providerCall, eventSink: () => {},
    });
    assert.deepEqual(productionResult, before);
  }
});

test("privacy-safe runtime event contains no raw clinical or identifying content", async () => {
  const lines = [];
  await runConversationInterpreterShadow({
    input: {
      patient: { name: "PRIVATE NAME" }, vitals: { oxygen: 91 },
      patientMessage: "મને તાવ છે", conversation: [], existingSymptoms: [],
    },
    productionResult: { symptoms: [{ id: "fever", present: true }] },
    config: { enabled: true, sampleRate: 1, timeoutMs: 50 }, random: () => 0,
    providerCall: async () => ({ text: JSON.stringify(validOutput()), provider: "mock", model: "mock" }),
    eventSink: (value) => lines.push(value),
  });
  assert.equal(lines.length, 1);
  assert.doesNotMatch(lines[0], /PRIVATE NAME|મને તાવ|oxygen|patient|vitals|evidenceText|gujarati|englishMeaning|reply/i);
});
