import test from "node:test";
import assert from "node:assert/strict";
import { createBrowserSpeechRecognition, mapRecognitionLanguage, transcriptFromResults } from "./speechRecognition.js";

function recognitionHarness({ webkit = false } = {}) {
  const calls = { starts: 0, stops: 0 };
  class Recognition {
    start() { calls.starts += 1; this.onstart?.(); }
    stop() { calls.stops += 1; this.onend?.(); }
  }
  return { browser: webkit ? { webkitSpeechRecognition: Recognition } : { SpeechRecognition: Recognition }, calls };
}

test("browser SpeechRecognition starts with interim single-utterance language settings", () => {
  const { browser, calls } = recognitionHarness();
  let listening = false;
  const controller = createBrowserSpeechRecognition({ browser, language: "Gujarati", onStart: () => { listening = true; } });
  controller.start();
  assert.equal(calls.starts, 1);
  assert.equal(listening, true);
  assert.equal(controller.recognition.lang, "gu-IN");
  assert.equal(controller.recognition.continuous, false);
  assert.equal(controller.recognition.interimResults, true);
});

test("webkitSpeechRecognition fallback starts and maps all supported patient languages", () => {
  const { browser, calls } = recognitionHarness({ webkit: true });
  const controller = createBrowserSpeechRecognition({ browser, language: "Hindi" });
  controller.start();
  assert.equal(calls.starts, 1);
  assert.deepEqual(
    ["Gujarati", "Hindi", "English", "Marathi", "Bengali", "Tamil", "Telugu", "Kannada"].map(mapRecognitionLanguage),
    ["gu-IN", "hi-IN", "en-IN", "mr-IN", "bn-IN", "ta-IN", "te-IN", "kn-IN"],
  );
});

test("interim and final results update editable text without submitting", () => {
  const { browser } = recognitionHarness();
  const updates = [];
  let submissions = 0;
  const controller = createBrowserSpeechRecognition({ browser, onResult: (text) => updates.push(text) });
  controller.recognition.onresult({ resultIndex: 0, results: [[{ transcript: "મને " }], [{ transcript: "તાવ છે" }]] });
  submissions += 0;
  assert.deepEqual(updates, ["મને તાવ છે"]);
  assert.equal(submissions, 0);
  assert.equal(transcriptFromResults({ resultIndex: 1, results: [[{ transcript: "ignored" }], [{ transcript: "editable" }]] }), "editable");
});

test("stop, error and cleanup end listening without making typed input unusable", () => {
  const { browser, calls } = recognitionHarness();
  let listening = true;
  let typed = "existing typed response";
  let error = "";
  const controller = createBrowserSpeechRecognition({
    browser,
    onEnd: () => { listening = false; },
    onError: (message) => { error = message; listening = false; },
  });
  controller.recognition.onerror({ error: "network" });
  assert.equal(error, "Voice recognition unavailable. Text input remains available.");
  assert.equal(typed, "existing typed response");
  controller.stop();
  assert.equal(listening, false);
  controller.dispose();
  assert.equal(calls.stops, 2);
});
