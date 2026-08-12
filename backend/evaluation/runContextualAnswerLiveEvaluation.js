import Groq from "groq-sdk";

import {
  buildContextualClassificationPrompt,
  interpretContextualAnswerWithProvider,
} from "../services/contextualAnswerInterpreter.js";

const ENABLE_FLAG = "RURALCARE_CONTEXTUAL_EVAL_LIVE";
const DEFAULT_MODEL = "llama-3.3-70b-versatile";
const DEFAULT_TIMEOUT_MS = 10000;
const MAX_TOKENS = 120;

const CASES = Object.freeze([
  { id: "frequency-range-romanized", questionType: "frequency", symptomId: "diarrhea",
    language: "Romanized Gujarati", answer: "5 thi 6 vaar",
    expected: { type: "range", min: 5, max: 6, unit: "times_per_day" } },
  { id: "frequency-approximate-english", questionType: "frequency", symptomId: "diarrhea",
    language: "English", answer: "roughly half a dozen today",
    expected: { type: "approximate", value: 6, unit: "times_per_day" } },
  { id: "frequency-approximate-hinglish", questionType: "frequency", symptomId: "vomiting",
    language: "Hinglish", answer: "din bhar mila ke kareeb saat dafa",
    expected: { type: "approximate", value: 7, unit: "times_per_day" } },
  { id: "duration-exact-romanized", questionType: "duration", symptomId: "fever",
    language: "Romanized Gujarati", answer: "3 divas thi", expected: "3 days" },
  { id: "duration-approximate-romanized", questionType: "duration", symptomId: "fever",
    language: "Romanized Gujarati", answer: "exact yaad nathi pan lagbhag tran divas",
    expected: { type: "approximate", value: 3, unit: "days" } },
  { id: "duration-approximate-hinglish", questionType: "duration", symptomId: "cough",
    language: "Hinglish", answer: "shayad do hafte ke aas paas",
    expected: { type: "approximate", value: 2, unit: "weeks" } },
  { id: "severity-mild-romanized", questionType: "severity", symptomId: "fever",
    language: "Romanized Gujarati", answer: "thodo", expected: "mild" },
  { id: "severity-severe-hinglish", questionType: "severity", symptomId: "headache",
    language: "Hinglish", answer: "kaafi zyada", expected: "severe" },
  { id: "severity-moderate-gujarati", questionType: "severity", symptomId: "abdominalPain",
    language: "Gujarati", answer: "ન બહુ હળવું, ન બહુ વધારે", expected: "moderate" },
  { id: "severity-moderate-english", questionType: "severity", symptomId: "headache",
    language: "English", answer: "noticeable, but nowhere near extreme", expected: "moderate" },
  { id: "severity-moderate-romanized", questionType: "severity", symptomId: "fever",
    language: "Romanized Gujarati", answer: "vacche jetlu lage che, ekdam ochhu ke khub nathi", expected: "moderate" },
  { id: "severity-moderate-hinglish", questionType: "severity", symptomId: "weakness",
    language: "Hinglish", answer: "beech ke level ka hai, extreme nahi", expected: "moderate" },
  { id: "current-absent-romanized", questionType: "currentStatus", symptomId: "breathingDifficulty",
    language: "Romanized Gujarati", answer: "atyare nathi", expected: false },
  { id: "current-prior-but-absent", questionType: "currentStatus", symptomId: "fever",
    language: "Romanized Gujarati", answer: "pehla hatu pan have nathi", expected: false },
  { id: "current-present-gujarati", questionType: "currentStatus", symptomId: "cough",
    language: "Gujarati", answer: "હમણાં પણ ચાલુ જ છે", expected: true },
]);

function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

function positiveInteger(value, fallback) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : fallback;
}

function sameSemanticValue(actual, expected) {
  if (Object.is(actual, expected)) return true;
  if (!actual || !expected || typeof actual !== "object" || typeof expected !== "object") return false;
  if (actual.type !== expected.type || actual.unit !== expected.unit) return false;
  if (expected.type === "range") return actual.min === expected.min && actual.max === expected.max;
  return actual.value === expected.value;
}

function safeProviderError(error) {
  const status = Number(error?.status) || null;
  const category = status === 401 ? "authentication" : status === 429 ? "rate_limit" :
    status === 400 ? "invalid_request" : error?.name === "APIConnectionTimeoutError" ? "timeout" :
      error?.name === "APIConnectionError" ? "connection" : "provider_error";
  return { status, code: clean(error?.code) || null, category };
}

function createGroqClassifier({ apiKey, model, timeoutMs }, counters) {
  const client = new Groq({ apiKey, timeout: timeoutMs, maxRetries: 0 });
  return async (prompt) => {
    counters.attempted += 1;
    try {
      const completion = await client.chat.completions.create({
        model,
        messages: [
          { role: "system", content: "Return only one valid JSON object. No Markdown or explanatory text." },
          { role: "user", content: prompt },
        ],
        temperature: 0,
        max_completion_tokens: MAX_TOKENS,
        response_format: { type: "json_object" },
      });
      const text = clean(completion?.choices?.[0]?.message?.content);
      if (!text) throw new Error("empty_provider_response");
      counters.successful += 1;
      return text;
    } catch (error) {
      counters.failures.push(safeProviderError(error));
      throw error;
    }
  };
}

if (process.env[ENABLE_FLAG] !== "true") {
  console.error(JSON.stringify({ success: false, code: "LIVE_CONTEXTUAL_EVALUATION_DISABLED",
    requiredFlag: ENABLE_FLAG }));
  process.exitCode = 2;
} else if (!clean(process.env.GROQ_API_KEY)) {
  console.error(JSON.stringify({ success: false, code: "LIVE_PROVIDER_NOT_CONFIGURED",
    requiredVariable: "GROQ_API_KEY" }));
  process.exitCode = 2;
} else {
  const model = clean(process.env.GROQ_MODEL) || DEFAULT_MODEL;
  const timeoutMs = positiveInteger(process.env.GROQ_TIMEOUT_MS, DEFAULT_TIMEOUT_MS);
  const counters = { attempted: 0, successful: 0, failures: [] };
  const classify = createGroqClassifier({ apiKey: process.env.GROQ_API_KEY, model, timeoutMs }, counters);
  const cases = [];

  for (const fixture of CASES) {
    const beforeAttempts = counters.attempted;
    const beforeSuccesses = counters.successful;
    const startedAt = performance.now();
    const interpretation = await interpretContextualAnswerWithProvider({
      questionKey: `symptom:${fixture.symptomId}:${fixture.questionType}`,
      questionType: fixture.questionType,
      symptomId: fixture.symptomId,
      patientLanguage: fixture.language,
      rawAnswer: fixture.answer,
      conversationState: null,
    }, classify, { providerFirst: true });
    const providerAttempted = counters.attempted > beforeAttempts;
    const providerSucceeded = counters.successful > beforeSuccesses;
    const passed = interpretation.recognized && sameSemanticValue(interpretation.value, fixture.expected);
    cases.push({
      id: fixture.id,
      questionType: fixture.questionType === "currentStatus" ? "current_status" : fixture.questionType,
      recognized: interpretation.recognized,
      normalizedValue: interpretation.value,
      confidence: interpretation.confidence,
      interpretationSource: interpretation.interpretationType,
      providerAttempted,
      providerSucceeded,
      passed,
      latencyMs: Math.round((performance.now() - startedAt) * 100) / 100,
    });
  }

  const averageLatencyMs = cases.reduce((sum, item) => sum + item.latencyMs, 0) / cases.length;
  const fallbackCount = cases.filter((item) => item.providerAttempted && !item.providerSucceeded).length;
  console.log(JSON.stringify({
    evaluation: "live-contextual-answer-interpreter",
    model,
    cases,
    summary: {
      cases: cases.length,
      successfulGroqCalls: counters.successful,
      providerFailures: counters.failures.length,
      semanticPassCount: cases.filter((item) => item.passed).length,
      averageLatencyMs: Math.round(averageLatencyMs * 100) / 100,
      fallbackCount,
      providerFailureCategories: counters.failures.reduce((counts, item) => {
        const key = `${item.category}:${item.status ?? "none"}${item.code ? `:${item.code}` : ""}`;
        counts[key] = (counts[key] || 0) + 1;
        return counts;
      }, {}),
    },
  }, null, 2));
}
