import "dotenv/config";
import { translateText } from "../services/translationService.js";

if (process.env.GOOGLE_TRANSLATION_ENABLED?.trim().toLowerCase() !== "true") {
  console.error("GOOGLE_TRANSLATION_ENABLED must be true for this opt-in evaluation.");
  process.exitCode = 1;
} else if (!process.env.GOOGLE_TRANSLATE_API_KEY?.trim()) {
  console.error("GOOGLE_TRANSLATE_API_KEY is required for this opt-in evaluation.");
  process.exitCode = 1;
} else {
  const cases = ["mane sakhat mathu dukhe che", "5 thi 6 vaar", "2 mahina thi", "pet ma bau dukhe che"];
  for (const text of cases) {
    const result = await translateText({ text, sourceLanguage: "Romanized Gujarati", targetLanguage: "en" });
    console.log(JSON.stringify({ technicallySucceeded: result.success, translatedText: result.translatedText,
      detectedLanguage: result.detectedLanguage, translationTrusted: result.translationTrusted === true,
      latencyMs: result.latencyMs,
      failureCategory: result.failureCategory || null }));
  }
}
