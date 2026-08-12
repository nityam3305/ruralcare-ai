import assert from "node:assert/strict";
import test from "node:test";

import { assessTranslationTrust, translateText, translationMetadata } from "./translationService.js";
import { evaluateImmediateCriticalSafety } from "./triageEngine.js";

const okResponse = (translatedText = "translated", detectedSourceLanguage = "gu") => ({
  ok: true, status: 200,
  json: async () => ({ data: { translations: [{ translatedText, detectedSourceLanguage }] } }),
});

test("Google translation succeeds with minimum utterance-only request and preserves original text", async () => {
  let request;
  const result = await translateText({
    text: "મને માથું દુખે છે", sourceLanguage: "Gujarati", targetLanguage: "English",
    enabled: true, apiKey: "test-key", offline: false,
    fetchImpl: async (url, options) => { request = { url, options }; return okResponse("I have a headache."); },
  });
  assert.equal(result.success, true);
  assert.equal(result.originalText, "મને માથું દુખે છે");
  assert.equal(result.translatedText, "I have a headache.");
  assert.equal(result.sourceLanguage, "gu");
  assert.equal(result.targetLanguage, "en");
  assert.equal(result.translationTrusted, true);
  assert.deepEqual(JSON.parse(request.options.body), { q: "મને માથું દુખે છે", target: "en", format: "text", source: "gu" });
  assert.doesNotMatch(request.options.body, /hospital|token|vitals|staff/i);
});

test("Romanized language uses selected context but permits provider auto-detection", async () => {
  let body;
  const result = await translateText({ text: "mane mathu dukhe che", sourceLanguage: "Romanized Gujarati",
    targetLanguage: "en", enabled: true, apiKey: "test-key", offline: false,
    fetchImpl: async (_url, options) => { body = JSON.parse(options.body); return okResponse("I have a headache.", "gu"); } });
  assert.equal(Object.hasOwn(body, "source"), false);
  assert.equal(result.detectedLanguage, "gu");
  assert.equal(result.translationTrusted, false);
  assert.equal(result.originalText, "mane mathu dukhe che");
});

test("disabled, missing-key and offline translation fail closed without network calls", async () => {
  for (const options of [
    { enabled: false, apiKey: "test-key", offline: false, expected: "disabled" },
    { enabled: true, apiKey: "", offline: false, expected: "authentication" },
    { enabled: true, apiKey: "test-key", offline: true, expected: "offline" },
  ]) {
    let calls = 0;
    const result = await translateText({ text: "original", targetLanguage: "en", ...options,
      fetchImpl: async () => { calls += 1; return okResponse(); } });
    assert.equal(calls, 0);
    assert.equal(result.success, false);
    assert.equal(result.failureCategory, options.expected);
    assert.equal(result.originalText, "original");
  }
});

test("timeout, authentication, rate limit and malformed responses are normalized without retries", async () => {
  const cases = [
    ["timeout", (_url, { signal }) => new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))))],
    ["authentication", async () => ({ ok: false, status: 401 })],
    ["rate_limit", async () => ({ ok: false, status: 429 })],
    ["provider_error", async () => ({ ok: true, status: 200, json: async () => ({ unexpected: true }) })],
  ];
  for (const [expected, fetchImpl] of cases) {
    let calls = 0;
    const result = await translateText({ text: "private utterance", targetLanguage: "en", enabled: true,
      apiKey: "test-key", offline: false, timeoutMs: 5,
      fetchImpl: async (...args) => { calls += 1; return fetchImpl(...args); } });
    assert.equal(calls, 1, expected);
    assert.equal(result.success, false, expected);
    assert.equal(result.failureCategory, expected);
    assert.equal(result.originalText, "private utterance");
    assert.equal(result.translatedText, null);
  }
});

test("translation metadata is privacy-safe and translation has no triage authority", async () => {
  const translated = await translateText({ text: "patient text", targetLanguage: "en", enabled: true,
    apiKey: "test-key", offline: false, fetchImpl: async () => okResponse("critical emergency diagnosis") });
  const metadata = translationMetadata(translated);
  assert.deepEqual(Object.keys(metadata).sort(), ["failureCategory", "translationAttempted", "translationLatencyMs", "translationProvider", "translationSucceeded", "translationTrusted"].sort());
  assert.doesNotMatch(JSON.stringify(metadata), /patient text|critical emergency diagnosis|test-key/);
  const before = evaluateImmediateCriticalSafety({ vitals: { oxygen: 98 }, symptoms: [] });
  const after = evaluateImmediateCriticalSafety({ vitals: { oxygen: 98 }, symptoms: [], translatedText: translated.translatedText });
  assert.deepEqual(after, before);
});

test("translation trust rejects incompatible detection and all transliterated input generically", () => {
  assert.equal(assessTranslationTrust({ success: true, originalText: "ગુજરાતી લખાણ",
    selectedLanguage: "Gujarati", detectedLanguage: "gu" }), true);
  assert.equal(assessTranslationTrust({ success: true, originalText: "romanized patient input",
    selectedLanguage: "Gujarati", detectedLanguage: "haw" }), false);
  assert.equal(assessTranslationTrust({ success: true, originalText: "romanized patient input",
    selectedLanguage: "Romanized Gujarati", detectedLanguage: "gu" }), false);
  assert.equal(assessTranslationTrust({ success: true, originalText: "mixed latin input",
    selectedLanguage: "Hinglish", detectedLanguage: "hi" }), false);
});
