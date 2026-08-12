import { apiRequest } from "./apiClient.js";

export const MAX_RECORDING_SECONDS = 30;
export const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
export const TRANSCRIPTION_TIMEOUT_MS = 9000;
export const AUDIO_MIME_CANDIDATES = Object.freeze([
  "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/ogg", "audio/mp4",
]);

const MIME_EXTENSIONS = Object.freeze({
  "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a",
  "audio/wav": "wav", "audio/x-wav": "wav", "audio/mpeg": "mp3", "audio/x-m4a": "m4a",
});
const activeUploads = new WeakSet();

export class VoiceInputError extends Error {
  constructor(category, message, options) { super(message, options); this.name = "VoiceInputError"; this.category = category; }
}

export function appendTranscript(current, transcript) {
  const existing = typeof current === "string" ? current.trimEnd() : "";
  const incoming = typeof transcript === "string" ? transcript.trim() : "";
  if (!incoming) return existing;
  return existing ? `${existing} ${incoming}` : incoming;
}

export function selectRecordingMimeType(MediaRecorderClass = globalThis.MediaRecorder) {
  if (typeof MediaRecorderClass?.isTypeSupported !== "function") return "";
  return AUDIO_MIME_CANDIDATES.find((type) => MediaRecorderClass.isTypeSupported(type)) || "";
}

export function audioFilename(mimeType) {
  const base = String(mimeType || "").split(";")[0].trim().toLowerCase();
  return `recording.${MIME_EXTENSIONS[base] || "webm"}`;
}

function categoryForResponse(status, code) {
  if (status === 401) return "authentication";
  if (status === 403) return "authorization";
  if (status === 413 || code === "AUDIO_TOO_LARGE") return "file_too_large";
  if (status === 415 || code === "UNSUPPORTED_AUDIO_TYPE") return "unsupported_format";
  if (status === 429 || code === "PROVIDER_RATE_LIMIT") return "rate_limit";
  if (code === "PROVIDER_AUTHENTICATION") return "provider_auth";
  if (code === "TRANSCRIPTION_TIMEOUT" || status === 504) return "timeout";
  if (code === "TRANSCRIPTION_UNAVAILABLE") return "feature_disabled";
  if (status === 422 || code === "EMPTY_AUDIO" || code === "EMPTY_TRANSCRIPTION") return "invalid_audio";
  if (status >= 500) return "backend_unavailable";
  return "unknown";
}

export function voiceInputMessage(category) {
  return ({
    microphone_permission: "Microphone permission was denied.",
    unsupported_browser: "Voice recording is not supported in this browser.",
    offline: "Voice transcription needs connectivity.",
    authentication: "Your session has expired. Please sign in again.",
    authorization: "This account cannot use voice transcription.",
    feature_disabled: "Voice transcription is currently unavailable.",
    file_too_large: "The recording is too large. Please record a shorter response.",
    unsupported_format: "This browser's audio format is not supported.",
    provider_auth: "Voice transcription is currently unavailable.",
    rate_limit: "Voice transcription is busy. Please try again shortly.",
    timeout: "Voice transcription unavailable. You can continue by typing.",
    backend_unavailable: "Voice transcription is currently unavailable.",
    invalid_audio: "No clear speech was detected.",
  })[category] || "Voice transcription is currently unavailable.";
}

export async function transcribeRecording({ blob, language, durationSeconds, signal, timeoutMs = TRANSCRIPTION_TIMEOUT_MS,
  online = globalThis.navigator?.onLine !== false }) {
  if (!online) throw new VoiceInputError("offline", voiceInputMessage("offline"));
  if (!(blob instanceof Blob) || blob.size === 0) throw new VoiceInputError("invalid_audio", voiceInputMessage("invalid_audio"));
  if (blob.size > MAX_AUDIO_BYTES) throw new VoiceInputError("file_too_large", voiceInputMessage("file_too_large"));
  if (activeUploads.has(blob)) throw new VoiceInputError("unknown", "This recording is already being transcribed.");

  const controller = new AbortController();
  let timedOut = false;
  const abortFromCaller = () => controller.abort(signal?.reason);
  if (signal?.aborted) abortFromCaller();
  else signal?.addEventListener?.("abort", abortFromCaller, { once: true });
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  const form = new FormData();
  form.append("audio", blob, audioFilename(blob.type));
  activeUploads.add(blob);
  try {
    const response = await apiRequest("/api/transcription", {
      method: "POST", body: form, signal: controller.signal,
      headers: { "X-Patient-Language": language || "", "X-Audio-Duration-Seconds": String(durationSeconds || "") },
    });
    let data;
    try { data = await response.json(); } catch { throw new VoiceInputError("backend_unavailable", voiceInputMessage("backend_unavailable")); }
    if (!response.ok || !data?.success) {
      const category = categoryForResponse(response.status, data?.code);
      throw new VoiceInputError(category, voiceInputMessage(category));
    }
    const transcript = typeof data.transcript === "string" ? data.transcript.trim() : "";
    if (!transcript) throw new VoiceInputError("invalid_audio", voiceInputMessage("invalid_audio"));
    return { success: true, transcript, detectedLanguage: data.detectedLanguage || null,
      provider: data.provider || null, latencyMs: Number.isFinite(data.latencyMs) ? data.latencyMs : null };
  } catch (error) {
    if (error instanceof VoiceInputError) throw error;
    if (error?.name === "AbortError") {
      if (!timedOut && signal?.aborted) throw error;
      throw new VoiceInputError("timeout", voiceInputMessage("timeout"), { cause: error });
    }
    if (error instanceof TypeError) {
      throw new VoiceInputError("backend_unavailable", voiceInputMessage("backend_unavailable"), { cause: error });
    }
    throw new VoiceInputError("unknown", voiceInputMessage("unknown"), { cause: error });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener?.("abort", abortFromCaller);
    activeUploads.delete(blob);
  }
}

export function createAudioRecorder({ mediaDevices = globalThis.navigator?.mediaDevices, MediaRecorderClass = globalThis.MediaRecorder,
  secureContext = globalThis.isSecureContext !== false, maxSeconds = MAX_RECORDING_SECONDS, now = () => Date.now(),
  setIntervalFn = setInterval, clearIntervalFn = clearInterval, onState, onElapsed, onStopped, onError } = {}) {
  let recorder = null; let stream = null; let timer = null; let chunks = []; let startedAt = 0; let cancelled = false;
  const cleanup = () => { if (timer) clearIntervalFn(timer); timer = null; stream?.getTracks?.().forEach((track) => track.stop()); stream = null; };
  return {
    async start() {
      if (recorder?.state === "recording") return false;
      if (!secureContext || !mediaDevices?.getUserMedia || !MediaRecorderClass) {
        throw new VoiceInputError("unsupported_browser", voiceInputMessage("unsupported_browser"));
      }
      try {
        stream = await mediaDevices.getUserMedia({ audio: true }); chunks = []; cancelled = false; startedAt = now();
        const mimeType = selectRecordingMimeType(MediaRecorderClass);
        recorder = mimeType ? new MediaRecorderClass(stream, { mimeType }) : new MediaRecorderClass(stream);
        recorder.ondataavailable = (event) => { if (event.data?.size) chunks.push(event.data); };
        recorder.onerror = () => { cleanup(); onState?.("idle"); onError?.(new VoiceInputError("unknown", "Recording failed.")); };
        recorder.onstop = () => {
          const durationSeconds = Math.min(maxSeconds, Math.max(0, (now() - startedAt) / 1000));
          const type = recorder.mimeType || chunks[0]?.type || mimeType;
          const blob = cancelled ? null : new Blob(chunks, type ? { type } : undefined);
          cleanup(); onState?.("idle");
          if (blob) onStopped?.({ blob, durationSeconds, mimeType: type || blob.type || "" });
          chunks = [];
        };
        recorder.start(); onState?.("recording"); onElapsed?.(0);
        timer = setIntervalFn(() => {
          const elapsed = Math.min(maxSeconds, Math.floor((now() - startedAt) / 1000));
          onElapsed?.(elapsed);
          if (elapsed >= maxSeconds && recorder?.state === "recording") recorder.stop();
        }, 250);
        return true;
      } catch (error) {
        cleanup(); onState?.("idle");
        if (error?.name === "NotAllowedError" || error?.name === "SecurityError") {
          throw new VoiceInputError("microphone_permission", voiceInputMessage("microphone_permission"), { cause: error });
        }
        if (error instanceof VoiceInputError) throw error;
        throw new VoiceInputError("unknown", "Microphone recording could not start.", { cause: error });
      }
    },
    stop() { if (recorder?.state === "recording") recorder.stop(); },
    cancel() { cancelled = true; if (recorder?.state === "recording") recorder.stop(); else cleanup(); },
    dispose() { cancelled = true; if (recorder?.state === "recording") recorder.stop(); cleanup(); },
    getState() { return recorder?.state || "inactive"; },
  };
}
