import assert from "node:assert/strict";
import test from "node:test";
import { SPEECH_TRANSCRIPTION_CONFIG } from "../config/constants.js";
import { mapTranscriptionLanguage, normalizeTranscriptionResponse, transcribeAudio, TranscriptionError, validateAudioInput } from "./speechTranscriptionService.js";

test("maps supported patient languages to provider hints", () => {
  assert.equal(mapTranscriptionLanguage("Gujarati"), "gu");
  assert.equal(mapTranscriptionLanguage("hi-IN"), "hi");
  assert.equal(mapTranscriptionLanguage("unsupported"), null);
});

test("audio validation accepts supported memory buffers and rejects unsafe input", () => {
  const valid = validateAudioInput({ audio: Buffer.from("audio"), mimeType: "audio/webm;codecs=opus", durationSeconds: 12 });
  assert.equal(valid.extension, "webm");
  assert.throws(() => validateAudioInput({ audio: Buffer.from("x"), mimeType: "video/mp4" }), (error) => error instanceof TranscriptionError && error.code === "UNSUPPORTED_AUDIO_TYPE");
  assert.throws(() => validateAudioInput({ audio: Buffer.alloc(0), mimeType: "audio/wav" }), (error) => error.code === "EMPTY_AUDIO");
  assert.throws(() => validateAudioInput({ audio: Buffer.alloc(8 * 1024 * 1024 + 1), mimeType: "audio/wav" }), (error) => error.code === "AUDIO_TOO_LARGE");
  assert.throws(() => validateAudioInput({ audio: Buffer.from("x"), mimeType: "audio/wav", durationSeconds: 40 }), (error) => error.code === "INVALID_AUDIO_DURATION");
});

test("provider output is normalized without internal objects or translation invention", () => {
  assert.deepEqual(normalizeTranscriptionResponse({ text: "  મને તાવ છે  ", language: "gu", confidence: 2, internal: "secret" }, { language: "gu", provider: "mock" }), {
    transcript: "મને તાવ છે", language: "gu", confidence: 1, provider: "mock", translatedText: null, warnings: [],
  });
  assert.throws(() => normalizeTranscriptionResponse({ text: " " }, { language: "gu", provider: "mock" }), (error) => error.code === "EMPTY_TRANSCRIPTION");
});

test("disabled transcription makes no provider attempt", async () => {
  const previous = SPEECH_TRANSCRIPTION_CONFIG.enabled; SPEECH_TRANSCRIPTION_CONFIG.enabled = false; let calls = 0;
  try {
    await assert.rejects(transcribeAudio({ audio: Buffer.from("audio"), mimeType: "audio/webm" },
      { providerCall: async () => { calls += 1; } }), (error) => error.code === "TRANSCRIPTION_UNAVAILABLE" && error.status === 503);
    assert.equal(calls, 0);
  } finally { SPEECH_TRANSCRIPTION_CONFIG.enabled = previous; }
});

test("provider authentication, rate limit, network and timeout failures stay distinct and retry-free", async () => {
  const previous = SPEECH_TRANSCRIPTION_CONFIG.enabled; const previousKey = process.env.GROQ_API_KEY;
  SPEECH_TRANSCRIPTION_CONFIG.enabled = true; process.env.GROQ_API_KEY = "test-only-placeholder";
  try {
    for (const [status, code, expectedStatus] of [[401, "PROVIDER_AUTHENTICATION", 503], [429, "PROVIDER_RATE_LIMIT", 429], [500, "PROVIDER_UNAVAILABLE", 503]]) {
      let calls = 0;
      await assert.rejects(transcribeAudio({ audio: Buffer.from("audio"), mimeType: "audio/webm" }, {
        fetchImpl: async () => { calls += 1; return new Response("", { status }); },
      }), (error) => error.code === code && error.status === expectedStatus);
      assert.equal(calls, 1);
    }
    let calls = 0;
    await assert.rejects(transcribeAudio({ audio: Buffer.from("audio"), mimeType: "audio/webm" }, {
      providerCall: async () => { calls += 1; throw new TypeError("network details"); },
    }), (error) => error.code === "PROVIDER_UNAVAILABLE" && error.status === 503);
    assert.equal(calls, 1);
    calls = 0;
    await assert.rejects(transcribeAudio({ audio: Buffer.from("audio"), mimeType: "audio/webm" }, {
      providerCall: async () => { calls += 1; throw Object.assign(new Error("private timeout"), { name: "AbortError" }); },
    }), (error) => error.code === "TRANSCRIPTION_TIMEOUT" && error.status === 504);
    assert.equal(calls, 1);
  } finally {
    SPEECH_TRANSCRIPTION_CONFIG.enabled = previous;
    if (previousKey === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = previousKey;
  }
});
