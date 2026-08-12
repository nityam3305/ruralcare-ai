const LANGUAGE_TAGS = Object.freeze({
  Gujarati: "gu-IN", Hindi: "hi-IN", English: "en-IN", Marathi: "mr-IN",
  Bengali: "bn-IN", Tamil: "ta-IN", Telugu: "te-IN", Kannada: "kn-IN",
});

export function mapSpeechLanguage(language) {
  if (typeof language !== "string") return null;
  const exact = LANGUAGE_TAGS[language.trim()];
  if (exact) return exact;
  const normalized = language.trim().toLowerCase();
  return Object.values(LANGUAGE_TAGS).find((tag) => tag.toLowerCase() === normalized) || null;
}

export function isPatientFacingSpeechMessage(message) {
  return message?.role === "assistant" && typeof message.originalText === "string" && message.originalText.trim().length > 0;
}

export function selectCompatibleVoice(voices, languageTag) {
  if (!languageTag || !Array.isArray(voices)) return null;
  const target = languageTag.toLowerCase();
  const primary = target.split("-")[0];
  return voices.find((voice) => String(voice?.lang || "").toLowerCase() === target)
    || voices.find((voice) => String(voice?.lang || "").toLowerCase().split("-")[0] === primary)
    || null;
}

export function createSpeechPlayback({ synth = globalThis.speechSynthesis, Utterance = globalThis.SpeechSynthesisUtterance,
  onState = () => {} } = {}) {
  let activeId = null;
  let status = "idle";
  let voices = Array.from(synth?.getVoices?.() || []);

  function update(nextStatus, messageId = activeId) {
    status = nextStatus;
    onState({ status: nextStatus, messageId: messageId || null });
  }

  function stop() {
    synth?.cancel?.();
    activeId = null;
    update("idle", null);
  }

  const refreshVoices = () => {
    voices = Array.from(synth?.getVoices?.() || []);
    if (status === "unavailable" && voices.length > 0) update("idle", null);
  };
  synth?.addEventListener?.("voiceschanged", refreshVoices);

  function play({ messageId, text, language }) {
    const languageTag = mapSpeechLanguage(language);
    if (!synth || !Utterance) return { ok: false, error: "Voice playback is unavailable in this browser." };
    if (!languageTag) return { ok: false, error: "Voice playback is unavailable for the selected language." };
    refreshVoices();
    const voice = selectCompatibleVoice(voices, languageTag);
    if (!voice) {
      update("unavailable", messageId);
      const languageName = typeof language === "string" && language.trim() ? language.trim() : "Selected-language";
      return { ok: false, error: `${languageName} voice is not available on this device.` };
    }
    const cleanText = typeof text === "string" ? text.trim().slice(0, 1200) : "";
    if (!cleanText) return { ok: false, error: "There is no patient-facing text to play." };

    synth.cancel();
    const utterance = new Utterance(cleanText);
    utterance.lang = languageTag;
    utterance.voice = voice;
    utterance.onstart = () => update("playing", messageId);
    utterance.onpause = () => update("paused", messageId);
    utterance.onresume = () => update("playing", messageId);
    utterance.onend = () => { activeId = null; update("idle", null); };
    utterance.onerror = () => { activeId = null; update("error", null); };
    activeId = messageId;
    update("loading", messageId);
    synth.speak(utterance);
    return { ok: true };
  }

  function pause() {
    if (activeId && status === "playing") synth?.pause?.();
  }

  function resume() {
    if (activeId && status === "paused") synth?.resume?.();
  }

  function dispose() {
    synth?.removeEventListener?.("voiceschanged", refreshVoices);
    stop();
  }

  return { play, pause, resume, stop, dispose, refreshVoices, getState: () => ({ activeId, status }) };
}
