import { SPEECH_TRANSCRIPTION_CONFIG } from "../config/constants.js";

const MIME_EXTENSIONS = new Map([
  ["audio/webm", "webm"], ["audio/wav", "wav"], ["audio/x-wav", "wav"],
  ["audio/mpeg", "mp3"], ["audio/mp4", "m4a"], ["audio/x-m4a", "m4a"],
  ["audio/ogg", "ogg"],
]);

const LANGUAGE_CODES = new Map([
  ["gujarati", "gu"], ["gu", "gu"], ["gu-in", "gu"],
  ["hindi", "hi"], ["hi", "hi"], ["hi-in", "hi"],
  ["english", "en"], ["en", "en"], ["en-in", "en"],
  ["marathi", "mr"], ["bengali", "bn"], ["tamil", "ta"],
  ["telugu", "te"], ["kannada", "kn"],
]);

export class TranscriptionError extends Error {
  constructor(code, status, message) { super(message); this.code = code; this.status = status; }
}

export function mapTranscriptionLanguage(value) {
  const key = typeof value === "string" ? value.trim().toLowerCase() : "";
  return LANGUAGE_CODES.get(key) || null;
}

export function validateAudioInput({ audio, mimeType, durationSeconds }) {
  if (!Buffer.isBuffer(audio) || audio.length === 0) throw new TranscriptionError("EMPTY_AUDIO", 422, "No audio was received.");
  const normalizedMime = String(mimeType || "").split(";")[0].trim().toLowerCase();
  if (!MIME_EXTENSIONS.has(normalizedMime)) throw new TranscriptionError("UNSUPPORTED_AUDIO_TYPE", 415, "Unsupported audio type.");
  if (audio.length > SPEECH_TRANSCRIPTION_CONFIG.maxBytes) throw new TranscriptionError("AUDIO_TOO_LARGE", 413, "Audio exceeds the upload limit.");
  const duration = Number(durationSeconds);
  if (Number.isFinite(duration) && (duration <= 0 || duration > SPEECH_TRANSCRIPTION_CONFIG.maxDurationSeconds + 1)) {
    throw new TranscriptionError("INVALID_AUDIO_DURATION", 422, "Audio duration is invalid.");
  }
  return { mimeType: normalizedMime, extension: MIME_EXTENSIONS.get(normalizedMime), durationSeconds: Number.isFinite(duration) ? duration : null };
}

export function normalizeTranscriptionResponse(raw, { language, durationSeconds, provider }) {
  const transcript = typeof raw?.text === "string" ? raw.text.trim() : "";
  if (!transcript) throw new TranscriptionError("EMPTY_TRANSCRIPTION", 502, "No speech could be transcribed.");
  const confidence = Number.isFinite(raw?.confidence) ? Math.max(0, Math.min(1, raw.confidence)) : null;
  return { transcript, language: typeof raw?.language === "string" && raw.language.trim() ? raw.language.trim() : language,
    confidence, provider, translatedText: null, warnings: [] };
}

async function callGroq({ audio, extension, mimeType, language, signal, fetchImpl = fetch }) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new TranscriptionError("TRANSCRIPTION_UNAVAILABLE", 503, "Voice transcription is unavailable.");
  const form = new FormData();
  form.append("file", new Blob([audio], { type: mimeType }), `utterance.${extension}`);
  form.append("model", SPEECH_TRANSCRIPTION_CONFIG.model);
  if (language) form.append("language", language);
  form.append("response_format", "verbose_json");
  const response = await fetchImpl("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: form, signal,
  });
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new TranscriptionError("PROVIDER_AUTHENTICATION", 503, "Voice transcription provider is unavailable.");
    }
    if (response.status === 429) {
      throw new TranscriptionError("PROVIDER_RATE_LIMIT", 429, "Voice transcription is temporarily busy.");
    }
    throw new TranscriptionError("PROVIDER_UNAVAILABLE", 503, "Voice transcription provider is unavailable.");
  }
  try { return await response.json(); } catch { throw new TranscriptionError("MALFORMED_PROVIDER_RESPONSE", 502, "Voice transcription failed."); }
}

export async function transcribeAudio(input, { providerCall, fetchImpl } = {}) {
  if (!SPEECH_TRANSCRIPTION_CONFIG.enabled) {
    console.info("Speech transcription operation", {
      transcriptionProviderAttempted: false,
      transcriptionProviderSucceeded: false,
      transcriptionFailureCategory: "feature_disabled",
      transcriptionLatencyMs: 0,
      transcriptionModel: SPEECH_TRANSCRIPTION_CONFIG.model,
      audioBytes: Buffer.isBuffer(input?.audio) ? input.audio.length : 0,
    });
    throw new TranscriptionError("TRANSCRIPTION_UNAVAILABLE", 503, "Voice transcription is unavailable.");
  }
  const validated = validateAudioInput(input);
  const language = mapTranscriptionLanguage(input.languageHint);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SPEECH_TRANSCRIPTION_CONFIG.timeoutMs);
  const startedAt = Date.now();
  let succeeded = false;
  let failureCategory = null;
  try {
    const call = providerCall || ((args) => callGroq({ ...args, fetchImpl }));
    const raw = await call({ audio: input.audio, ...validated, language, signal: controller.signal });
    const result = normalizeTranscriptionResponse(raw, { language, durationSeconds: validated.durationSeconds, provider: SPEECH_TRANSCRIPTION_CONFIG.provider });
    succeeded = true;
    return result;
  } catch (error) {
    if (error?.name === "AbortError") {
      failureCategory = "timeout";
      throw new TranscriptionError("TRANSCRIPTION_TIMEOUT", 504, "Voice transcription timed out.");
    }
    if (error instanceof TranscriptionError) {
      failureCategory = ({ PROVIDER_AUTHENTICATION: "authentication", PROVIDER_RATE_LIMIT: "rate_limit",
        PROVIDER_UNAVAILABLE: "provider_unavailable", EMPTY_TRANSCRIPTION: "empty_transcription",
        MALFORMED_PROVIDER_RESPONSE: "invalid_response", TRANSCRIPTION_UNAVAILABLE: "feature_disabled" })[error.code] || "provider_unavailable";
      throw error;
    }
    failureCategory = "provider_unavailable";
    throw new TranscriptionError("PROVIDER_UNAVAILABLE", 503, "Voice transcription provider is unavailable.");
  } finally {
    clearTimeout(timer);
    console.info("Speech transcription operation", {
      transcriptionProviderAttempted: true,
      transcriptionProviderSucceeded: succeeded,
      transcriptionFailureCategory: failureCategory,
      transcriptionLatencyMs: Date.now() - startedAt,
      transcriptionModel: SPEECH_TRANSCRIPTION_CONFIG.model,
      audioBytes: input.audio?.length || 0,
    });
  }
}
