import assert from "node:assert/strict";
import test from "node:test";
import { appendTranscript, createAudioRecorder, MAX_AUDIO_BYTES } from "./transcriptionApi.js";

test("transcript append preserves text entered during transcription", () => {
  assert.equal(appendTranscript("typed while waiting", "બે દિવસથી તાવ"), "typed while waiting બે દિવસથી તાવ");
  assert.equal(appendTranscript("", " hello "), "hello");
});

test("recorder cancellation stops tracks without exposing audio", async () => {
  const stopped = []; let state = ""; let trackStops = 0;
  class Recorder { constructor() { this.state = "inactive"; this.mimeType = "audio/webm"; } start() { this.state = "recording"; this.ondataavailable({ data: new Blob(["audio"], { type: this.mimeType }) }); } stop() { this.state = "inactive"; this.onstop(); } }
  const recorder = createAudioRecorder({ MediaRecorderClass: Recorder, mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => trackStops++ }] }) }, onState: (value) => { state = value; }, onStopped: (value) => stopped.push(value) });
  await recorder.start(); recorder.cancel();
  assert.equal(state, "idle"); assert.equal(stopped.length, 0); assert.equal(trackStops, 1);
});

test("audio upload limit remains eight MiB", () => assert.equal(MAX_AUDIO_BYTES, 8 * 1024 * 1024));
