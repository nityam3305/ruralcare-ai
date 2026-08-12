import assert from "node:assert/strict";
import test from "node:test";
import {
  appendTranscript, audioFilename, createAudioRecorder, MAX_AUDIO_BYTES,
  selectRecordingMimeType, transcribeRecording, TRANSCRIPTION_TIMEOUT_MS, VoiceInputError,
} from "./transcriptionApi.js";

test("transcript append preserves text entered during transcription without submitting", () => {
  assert.equal(appendTranscript("typed while waiting", "બે દિવસથી તાવ"), "typed while waiting બે દિવસથી તાવ");
  assert.equal(appendTranscript("", " hello "), "hello");
});

test("MIME negotiation selects supported browser output and matching filenames", () => {
  class Recorder { static isTypeSupported(type) { return type === "audio/ogg;codecs=opus"; } }
  assert.equal(selectRecordingMimeType(Recorder), "audio/ogg;codecs=opus");
  assert.equal(selectRecordingMimeType(class {}), "");
  assert.equal(audioFilename("audio/webm;codecs=opus"), "recording.webm");
  assert.equal(audioFilename("audio/mp4"), "recording.m4a");
});

function recorderHarness({ permissionError = null, chunk = "audio" } = {}) {
  let trackStops = 0; let interval = null; let clock = 0; const stopped = []; const states = [];
  class Recorder {
    static isTypeSupported(type) { return type === "audio/webm;codecs=opus"; }
    constructor(_stream, options) { this.state = "inactive"; this.mimeType = options?.mimeType || "audio/webm"; }
    start() { this.state = "recording"; if (chunk) this.ondataavailable({ data: new Blob([chunk], { type: this.mimeType }) }); }
    stop() { if (this.state !== "recording") return; this.state = "inactive"; this.onstop(); }
  }
  const recorder = createAudioRecorder({ MediaRecorderClass: Recorder,
    mediaDevices: { getUserMedia: async () => { if (permissionError) throw permissionError;
      return { getTracks: () => [{ stop: () => trackStops++ }] }; } },
    now: () => clock, setIntervalFn: (callback) => { interval = callback; return 1; }, clearIntervalFn: () => { interval = null; },
    onState: (state) => states.push(state), onStopped: (value) => stopped.push(value) });
  return { recorder, stopped, states, advance(ms) { clock += ms; interval?.(); }, trackStops: () => trackStops };
}

test("permission granted records, stops, and releases microphone tracks", async () => {
  const harness = recorderHarness();
  assert.equal(await harness.recorder.start(), true);
  harness.advance(1000); harness.recorder.stop();
  assert.equal(harness.stopped.length, 1);
  assert.equal(harness.stopped[0].blob.type, "audio/webm;codecs=opus");
  assert.equal(harness.trackStops(), 1);
});

test("permission denial and unsupported browser are categorized safely", async () => {
  const denied = recorderHarness({ permissionError: Object.assign(new Error("private"), { name: "NotAllowedError" }) });
  await assert.rejects(denied.recorder.start(), (error) => error instanceof VoiceInputError && error.category === "microphone_permission");
  const unsupported = createAudioRecorder({ mediaDevices: null, MediaRecorderClass: null });
  await assert.rejects(unsupported.start(), (error) => error.category === "unsupported_browser");
});

test("30-second timer stops automatically and cancel exposes no audio", async () => {
  const automatic = recorderHarness(); await automatic.recorder.start(); automatic.advance(30000);
  assert.equal(automatic.stopped.length, 1); assert.equal(automatic.stopped[0].durationSeconds, 30);
  const cancelled = recorderHarness(); await cancelled.recorder.start(); cancelled.recorder.cancel();
  assert.equal(cancelled.stopped.length, 0); assert.equal(cancelled.trackStops(), 1);
});

async function withFetch(response, action) {
  const original = globalThis.fetch; let calls = 0; let request = null;
  globalThis.fetch = async (_url, options) => { calls += 1; request = options; return typeof response === "function" ? response() : response; };
  try { return await action(() => ({ calls, request })); } finally { globalThis.fetch = original; }
}

test("transcription sends one authenticated FormData-compatible request without manual content type", async () => {
  const originalStorage = globalThis.sessionStorage;
  globalThis.sessionStorage = { getItem: () => "test-token", setItem() {}, removeItem() {} };
  try {
  await withFetch(new Response(JSON.stringify({ success: true, transcript: " hello ", detectedLanguage: "en", provider: "groq", latencyMs: 12 }),
    { status: 200, headers: { "Content-Type": "application/json" } }), async (inspect) => {
    const result = await transcribeRecording({ blob: new Blob(["audio"], { type: "audio/webm" }), language: "English", durationSeconds: 2 });
    const { calls, request } = inspect();
    assert.equal(calls, 1); assert.ok(request.body instanceof FormData);
    assert.equal(new Headers(request.headers).has("Content-Type"), false);
    assert.equal(new Headers(request.headers).get("Authorization"), "Bearer test-token");
    assert.equal(result.transcript, "hello");
  });
  } finally { globalThis.sessionStorage = originalStorage; }
});

test("demo transcription timeout is nine seconds and aborts a hanging request", async () => {
  assert.equal(TRANSCRIPTION_TIMEOUT_MS, 9000);
  let aborted = false; let calls = 0;
  await withFetch(() => { throw new Error("fetch stub should be replaced below"); }, async () => {
    const original = globalThis.fetch;
    globalThis.fetch = (_url, options) => {
      calls += 1;
      return new Promise((_resolve, reject) => options.signal.addEventListener("abort", () => {
        aborted = true;
        reject(Object.assign(new Error("private abort"), { name: "AbortError" }));
      }, { once: true }));
    };
    try {
      await assert.rejects(
        transcribeRecording({ blob: new Blob(["audio"], { type: "audio/webm" }), timeoutMs: 5 }),
        (error) => error.category === "timeout" &&
          error.message === "Voice transcription unavailable. You can continue by typing.",
      );
    } finally { globalThis.fetch = original; }
  });
  assert.equal(calls, 1);
  assert.equal(aborted, true);
});

test("failed transcription leaves typed assessment input unchanged", () => {
  const typedBeforeFailure = "existing typed response";
  assert.equal(appendTranscript(typedBeforeFailure, ""), typedBeforeFailure);
});

test("offline, zero-byte, duplicate, network, auth, format, size, provider and timeout failures are categorized", async () => {
  const blob = new Blob(["audio"], { type: "audio/webm" });
  await assert.rejects(transcribeRecording({ blob, online: false }), (error) => error.category === "offline");
  await assert.rejects(transcribeRecording({ blob: new Blob([]) }), (error) => error.category === "invalid_audio");
  await assert.rejects(transcribeRecording({ blob: new Blob([new Uint8Array(MAX_AUDIO_BYTES + 1)]) }), (error) => error.category === "file_too_large");
  for (const [status, code, category] of [[401, "AUTH", "authentication"], [403, "ROLE", "authorization"],
    [413, "AUDIO_TOO_LARGE", "file_too_large"], [415, "UNSUPPORTED_AUDIO_TYPE", "unsupported_format"],
    [503, "TRANSCRIPTION_UNAVAILABLE", "feature_disabled"], [503, "PROVIDER_AUTHENTICATION", "provider_auth"],
    [429, "PROVIDER_RATE_LIMIT", "rate_limit"], [504, "TRANSCRIPTION_TIMEOUT", "timeout"]]) {
    await withFetch(new Response(JSON.stringify({ success: false, code }), { status, headers: { "Content-Type": "application/json" } }),
      () => assert.rejects(transcribeRecording({ blob }), (error) => error.category === category));
  }
  await withFetch(() => { throw new TypeError("Failed to fetch"); },
    () => assert.rejects(transcribeRecording({ blob }), (error) => error.category === "backend_unavailable" && !/Failed to fetch/.test(error.message)));
});

test("same recording cannot be uploaded twice concurrently", async () => {
  let release;
  await withFetch(() => new Promise((resolve) => { release = () => resolve(new Response(JSON.stringify({ success: true, transcript: "ok" }),
    { status: 200, headers: { "Content-Type": "application/json" } })); }), async () => {
    const blob = new Blob(["audio"], { type: "audio/webm" });
    const first = transcribeRecording({ blob });
    await assert.rejects(transcribeRecording({ blob }), /already being transcribed/);
    release(); await first;
  });
});
