import assert from "node:assert/strict";
import test from "node:test";
import { createSpeechPlayback, isPatientFacingSpeechMessage, mapSpeechLanguage, selectCompatibleVoice } from "./speechPlayback.js";

class Utterance { constructor(text) { this.text = text; } }

function fakeSynth(voices = [{ lang: "gu-IN", name: "Gujarati local" }]) {
  return { voices, spoken: [], cancellations: 0, pauses: 0, resumes: 0, listeners: new Set(),
    getVoices() { return this.voices; }, cancel() { this.cancellations += 1; },
    addEventListener(name, listener) { if (name === "voiceschanged") this.listeners.add(listener); },
    removeEventListener(name, listener) { if (name === "voiceschanged") this.listeners.delete(listener); },
    emitVoicesChanged() { for (const listener of this.listeners) listener(); },
    speak(value) { this.spoken.push(value); value.onstart?.(); }, pause() { this.pauses += 1; this.spoken.at(-1)?.onpause?.(); },
    resume() { this.resumes += 1; this.spoken.at(-1)?.onresume?.(); } };
}

test("only visible assistant messages are eligible patient-facing speech", () => {
  assert.equal(isPatientFacingSpeechMessage({ role: "assistant", originalText: "પ્રશ્ન" }), true);
  assert.equal(isPatientFacingSpeechMessage({ role: "patient", originalText: "જવાબ" }), false);
  assert.equal(isPatientFacingSpeechMessage({ role: "internal", originalText: "reasoning" }), false);
});

test("language mapping and compatible voice selection fail closed", () => {
  assert.equal(mapSpeechLanguage("Gujarati"), "gu-IN");
  assert.equal(mapSpeechLanguage("unknown"), null);
  assert.equal(selectCompatibleVoice([{ lang: "en-US" }], "gu-IN"), null);
  assert.equal(selectCompatibleVoice([{ lang: "gu" }], "gu-IN").lang, "gu");
});

test("one playback is active, with pause, resume and cleanup", () => {
  const synth = fakeSynth(); const states = [];
  const playback = createSpeechPlayback({ synth, Utterance, onState: (state) => states.push(state) });
  assert.equal(playback.play({ messageId: "a", text: "પ્રથમ", language: "Gujarati" }).ok, true);
  assert.equal(playback.play({ messageId: "b", text: "બીજું", language: "Gujarati" }).ok, true);
  assert.equal(playback.getState().activeId, "b");
  playback.pause(); assert.equal(playback.getState().status, "paused");
  playback.resume(); assert.equal(playback.getState().status, "playing");
  playback.dispose(); assert.deepEqual(playback.getState(), { activeId: null, status: "idle" });
  assert.ok(synth.cancellations >= 3); assert.ok(states.some(({ status }) => status === "loading"));
});

test("unsupported or unavailable native speech leaves text mode usable", () => {
  const unavailable = createSpeechPlayback({ synth: null, Utterance: null });
  assert.equal(unavailable.play({ messageId: "a", text: "visible text", language: "Gujarati" }).ok, false);
  const missingVoice = createSpeechPlayback({ synth: fakeSynth([{ lang: "en-US" }]), Utterance });
  assert.match(missingVoice.play({ messageId: "a", text: "દેખાતું લખાણ", language: "Gujarati" }).error, /Gujarati voice is not available/);
  assert.equal(missingVoice.getState().status, "unavailable");
});

test("language-specific selection never uses the wrong voice", () => {
  assert.equal(selectCompatibleVoice([{ lang: "en-US" }, { lang: "hi-IN" }], "gu-IN"), null);
  assert.equal(selectCompatibleVoice([{ lang: "en-US" }, { lang: "en-IN" }], "en-IN").lang, "en-IN");
  assert.equal(selectCompatibleVoice([{ lang: "en-US" }], "en-IN").lang, "en-US");
  assert.equal(selectCompatibleVoice([{ lang: "hi-IN" }], "hi-IN").lang, "hi-IN");
});

test("asynchronous voiceschanged refreshes availability and cleanup removes the listener", () => {
  const synth = fakeSynth([]); const states = [];
  const playback = createSpeechPlayback({ synth, Utterance, onState: (state) => states.push(state) });
  assert.equal(playback.play({ messageId: "a", text: "પ્રશ્ન", language: "Gujarati" }).ok, false);
  synth.voices = [{ lang: "gu-IN", name: "Gujarati local" }];
  synth.emitVoicesChanged();
  assert.equal(playback.getState().status, "idle");
  assert.equal(playback.play({ messageId: "a", text: "પ્રશ્ન", language: "Gujarati" }).ok, true);
  playback.dispose();
  assert.equal(synth.listeners.size, 0);
  assert.ok(states.some(({ status }) => status === "unavailable"));
});
