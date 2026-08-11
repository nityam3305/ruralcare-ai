import assert from "node:assert/strict";
import test from "node:test";
import { mapTranscriptionLanguage, normalizeTranscriptionResponse, TranscriptionError, validateAudioInput } from "./speechTranscriptionService.js";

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
