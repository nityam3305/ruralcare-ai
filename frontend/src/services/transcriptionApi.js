import { apiRequest } from "./apiClient.js";

export const MAX_RECORDING_SECONDS = 30;
export const MAX_AUDIO_BYTES = 8 * 1024 * 1024;

export function appendTranscript(current, transcript) {
  const existing = typeof current === "string" ? current.trimEnd() : "";
  const incoming = typeof transcript === "string" ? transcript.trim() : "";
  if (!incoming) return existing;
  return existing ? `${existing} ${incoming}` : incoming;
}

export async function transcribeRecording({ blob, language, durationSeconds, signal }) {
  if (!(blob instanceof Blob) || blob.size === 0) throw new Error("No audio was recorded.");
  if (blob.size > MAX_AUDIO_BYTES) throw new Error("Recording is too large. Please record a shorter response.");
  const response = await apiRequest("/api/transcription", {
    method: "POST", body: blob, signal,
    headers: { "Content-Type": blob.type || "audio/webm", "X-Patient-Language": language || "", "X-Audio-Duration-Seconds": String(durationSeconds || "") },
  });
  let data;
  try { data = await response.json(); } catch { throw new Error("Transcription returned an invalid response."); }
  if (!response.ok || !data?.success) throw new Error(data?.error || "Voice transcription is unavailable. Type the response instead.");
  if (typeof data.transcript !== "string" || !data.transcript.trim()) throw new Error("No speech was detected. Type the response instead.");
  return data;
}

export function createAudioRecorder({ mediaDevices = globalThis.navigator?.mediaDevices, MediaRecorderClass = globalThis.MediaRecorder,
  maxSeconds = MAX_RECORDING_SECONDS, onState, onElapsed, onStopped, onError } = {}) {
  let recorder = null; let stream = null; let timer = null; let chunks = []; let startedAt = 0; let cancelled = false;
  const cleanup = () => { if (timer) clearInterval(timer); timer = null; stream?.getTracks?.().forEach((track) => track.stop()); stream = null; };
  return {
    async start() {
      if (recorder?.state === "recording") return false;
      if (!mediaDevices?.getUserMedia || !MediaRecorderClass) throw new Error("Microphone recording is unavailable in this browser.");
      try {
        stream = await mediaDevices.getUserMedia({ audio: true }); chunks = []; cancelled = false; startedAt = Date.now();
        recorder = new MediaRecorderClass(stream);
        recorder.ondataavailable = (event) => { if (event.data?.size) chunks.push(event.data); };
        recorder.onerror = () => { cleanup(); onState?.("idle"); onError?.(new Error("Recording failed. Typed input remains available.")); };
        recorder.onstop = () => {
          const durationSeconds = Math.min(maxSeconds, Math.max(0, (Date.now() - startedAt) / 1000));
          const type = recorder.mimeType || chunks[0]?.type || "audio/webm";
          const blob = cancelled ? null : new Blob(chunks, { type }); cleanup(); onState?.("idle");
          if (blob) onStopped?.({ blob, durationSeconds }); chunks = [];
        };
        recorder.start(); onState?.("recording"); onElapsed?.(0);
        timer = setInterval(() => { const elapsed = Math.min(maxSeconds, Math.floor((Date.now() - startedAt) / 1000)); onElapsed?.(elapsed); if (elapsed >= maxSeconds) recorder?.stop(); }, 250);
        return true;
      } catch (error) { cleanup(); onState?.("idle"); throw error; }
    },
    stop() { if (recorder?.state === "recording") recorder.stop(); },
    cancel() { cancelled = true; if (recorder?.state === "recording") recorder.stop(); else cleanup(); },
    dispose() { cancelled = true; if (recorder?.state === "recording") recorder.stop(); cleanup(); },
  };
}
