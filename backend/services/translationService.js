import {
  CONVERSATIONAL_INTERPRETER_OFFLINE_CONFIG,
  GOOGLE_TRANSLATION_CONFIG,
} from "../config/constants.js";

const ENDPOINT = "https://translation.googleapis.com/language/translate/v2";
const MAX_TEXT_LENGTH = 2000;

const LANGUAGE_CODES = Object.freeze({
  english: "en", gujarati: "gu", hindi: "hi", marathi: "mr", bengali: "bn",
  tamil: "ta", telugu: "te", kannada: "kn", hinglish: "hi",
  "romanized gujarati": "gu",
});

const clean = (value) => typeof value === "string" ? value.trim() : "";

export function resolveTranslationLanguage(value) {
  const normalized = clean(value).toLowerCase();
  if (/^[a-z]{2,3}(?:-[a-z]{2})?$/i.test(normalized)) return normalized.split("-")[0];
  return LANGUAGE_CODES[normalized] || null;
}

function failure(originalText, category, latencyMs = 0) {
  return {
    success: false, originalText, translatedText: null, sourceLanguage: null,
    targetLanguage: null, detectedLanguage: null, provider: "google-translate",
    failureCategory: category, latencyMs, translationTrusted: false,
  };
}

const SCRIPT_LANGUAGES = Object.freeze([
  [/\p{Script=Gujarati}/u, ["gu"]], [/\p{Script=Devanagari}/u, ["hi", "mr"]],
  [/\p{Script=Bengali}/u, ["bn"]], [/\p{Script=Tamil}/u, ["ta"]],
  [/\p{Script=Telugu}/u, ["te"]], [/\p{Script=Kannada}/u, ["kn"]],
]);

export function assessTranslationTrust({
  success, originalText, selectedLanguage, detectedLanguage,
} = {}) {
  if (success !== true) return false;
  const selectedLabel = clean(selectedLanguage).toLowerCase();
  const expected = resolveTranslationLanguage(selectedLanguage);
  const detected = resolveTranslationLanguage(detectedLanguage);
  if (!expected) return false;
  if (selectedLabel.includes("romanized") || selectedLabel === "hinglish" || selectedLabel.includes("latn")) {
    return false;
  }
  const scriptLanguages = SCRIPT_LANGUAGES.find(([pattern]) => pattern.test(clean(originalText)))?.[1] || null;
  if (scriptLanguages && !scriptLanguages.includes(expected)) return false;
  if (!scriptLanguages && expected !== "en" && /[A-Za-z]/.test(clean(originalText))) return false;
  return detected === expected;
}

function decodeEntities(value) {
  return clean(value)
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}

function categoryForStatus(status) {
  if (status === 401 || status === 403) return "authentication";
  if (status === 429) return "rate_limit";
  return "provider_error";
}

export async function translateText({
  text, sourceLanguage = null, targetLanguage = "en", fetchImpl = globalThis.fetch,
  enabled = GOOGLE_TRANSLATION_CONFIG.enabled, apiKey = GOOGLE_TRANSLATION_CONFIG.apiKey,
  timeoutMs = GOOGLE_TRANSLATION_CONFIG.timeoutMs,
  offline = CONVERSATIONAL_INTERPRETER_OFFLINE_CONFIG.enabled,
} = {}) {
  const originalText = clean(text).slice(0, MAX_TEXT_LENGTH);
  const startedAt = Date.now();
  if (!enabled) return failure(originalText, "disabled");
  if (offline) return failure(originalText, "offline");
  if (!clean(apiKey)) return failure(originalText, "authentication");
  if (!originalText || typeof fetchImpl !== "function") return failure(originalText, "provider_error");

  const target = resolveTranslationLanguage(targetLanguage);
  const source = resolveTranslationLanguage(sourceLanguage);
  if (!target) return failure(originalText, "provider_error");
  if (source && source === target) {
    return { success: true, originalText, translatedText: originalText, sourceLanguage: source,
      targetLanguage: target, detectedLanguage: source, provider: "google-translate", latencyMs: 0,
      translationTrusted: true };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.min(Math.max(Number(timeoutMs) || 3000, 1), 4000));
  try {
    const body = { q: originalText, target, format: "text" };
    if (source && !clean(sourceLanguage).toLowerCase().includes("romanized") &&
        clean(sourceLanguage).toLowerCase() !== "hinglish") body.source = source;
    const response = await fetchImpl(`${ENDPOINT}?key=${encodeURIComponent(apiKey)}`, {
      method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body), signal: controller.signal,
    });
    if (!response?.ok) return failure(originalText, categoryForStatus(response?.status), Date.now() - startedAt);
    const payload = await response.json();
    const translation = payload?.data?.translations?.[0];
    const translatedText = decodeEntities(translation?.translatedText);
    if (!translatedText) return failure(originalText, "provider_error", Date.now() - startedAt);
    const detectedLanguage = clean(translation.detectedSourceLanguage) || source;
    return {
      success: true, originalText, translatedText, sourceLanguage: source,
      targetLanguage: target, detectedLanguage,
      provider: "google-translate", latencyMs: Date.now() - startedAt,
      translationTrusted: assessTranslationTrust({ success: true, originalText,
        selectedLanguage: sourceLanguage, detectedLanguage }),
    };
  } catch (error) {
    return failure(originalText, error?.name === "AbortError" ? "timeout" : "provider_error", Date.now() - startedAt);
  } finally {
    clearTimeout(timeout);
  }
}

export function translationMetadata(result) {
  return {
    translationAttempted: !["disabled", "offline"].includes(result?.failureCategory),
    translationSucceeded: result?.success === true,
    translationProvider: "google-translate",
    translationLatencyMs: Number.isFinite(result?.latencyMs) ? result.latencyMs : 0,
    failureCategory: result?.success ? null : result?.failureCategory || "provider_error",
    translationTrusted: result?.translationTrusted === true,
  };
}
