const LANGUAGE_TAGS = Object.freeze({
  Gujarati: "gu-IN",
  Hindi: "hi-IN",
  English: "en-IN",
  Marathi: "mr-IN",
  Bengali: "bn-IN",
  Tamil: "ta-IN",
  Telugu: "te-IN",
  Kannada: "kn-IN",
});

export function mapRecognitionLanguage(language) {
  return LANGUAGE_TAGS[language] || "en-IN";
}

export function transcriptFromResults(event) {
  let transcript = "";
  for (let index = event?.resultIndex || 0; index < (event?.results?.length || 0); index += 1) {
    transcript += event.results[index]?.[0]?.transcript || "";
  }
  return transcript.trim();
}

export function createBrowserSpeechRecognition({
  browser = globalThis.window,
  language,
  onStart = () => {},
  onResult = () => {},
  onEnd = () => {},
  onError = () => {},
} = {}) {
  const Recognition = browser?.SpeechRecognition || browser?.webkitSpeechRecognition;
  if (!Recognition) return null;

  const recognition = new Recognition();
  recognition.lang = mapRecognitionLanguage(language);
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.onstart = onStart;
  recognition.onresult = (event) => onResult(transcriptFromResults(event));
  recognition.onerror = () => onError("Voice recognition unavailable. Text input remains available.");
  recognition.onend = onEnd;

  return {
    start: () => recognition.start(),
    stop: () => {
      try { recognition.stop(); } catch { /* already stopped */ }
    },
    dispose: () => {
      recognition.onstart = null;
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      try { recognition.stop?.(); } catch { /* already stopped */ }
    },
    recognition,
  };
}
