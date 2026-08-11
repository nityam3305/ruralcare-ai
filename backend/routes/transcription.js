import express from "express";
import { SPEECH_TRANSCRIPTION_CONFIG } from "../config/constants.js";
import { TranscriptionError, transcribeAudio, validateAudioInput } from "../services/speechTranscriptionService.js";

const router = express.Router();
const rawAudio = express.raw({ type: () => true, limit: SPEECH_TRANSCRIPTION_CONFIG.maxBytes });

router.post("/", (req, res, next) => rawAudio(req, res, (error) => {
  if (error?.type === "entity.too.large") return res.status(413).json({ success: false, code: "AUDIO_TOO_LARGE", error: "Audio exceeds the upload limit." });
  return error ? next(error) : next();
}), async (req, res) => {
  try {
    validateAudioInput({ audio: req.body, mimeType: req.get("content-type"), durationSeconds: req.get("x-audio-duration-seconds") });
    const transcriber = req.app?.locals?.speechTranscriber || transcribeAudio;
    const result = await transcriber({ audio: req.body, mimeType: req.get("content-type"), languageHint: req.get("x-patient-language"), durationSeconds: req.get("x-audio-duration-seconds") });
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    const safe = error instanceof TranscriptionError ? error : new TranscriptionError("TRANSCRIPTION_FAILED", 502, "Voice transcription failed.");
    return res.status(safe.status).json({ success: false, code: safe.code, error: safe.message });
  }
});

export default router;
