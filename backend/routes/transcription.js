import express from "express";
import { SPEECH_TRANSCRIPTION_CONFIG } from "../config/constants.js";
import { TranscriptionError, transcribeAudio, validateAudioInput } from "../services/speechTranscriptionService.js";

const router = express.Router();
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;
const rawAudio = express.raw({ type: () => true, limit: SPEECH_TRANSCRIPTION_CONFIG.maxBytes + MULTIPART_OVERHEAD_BYTES });

function multipartAudio(body, contentType) {
  const boundaryMatch = String(contentType || "").match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  const boundary = boundaryMatch?.[1] || boundaryMatch?.[2] || "";
  if (!Buffer.isBuffer(body) || !boundary || boundary.length > 200) {
    throw new TranscriptionError("INVALID_AUDIO_UPLOAD", 422, "Audio upload is invalid.");
  }
  const marker = Buffer.from(`--${boundary}`);
  let cursor = body.indexOf(marker);
  while (cursor !== -1) {
    const headersStart = cursor + marker.length + 2;
    const headersEnd = body.indexOf(Buffer.from("\r\n\r\n"), headersStart);
    if (headersEnd === -1) break;
    const headers = body.subarray(headersStart, headersEnd).toString("utf8");
    const next = body.indexOf(marker, headersEnd + 4);
    if (next === -1) break;
    if (/content-disposition:\s*form-data;[^\r\n]*name="audio"/i.test(headers)) {
      const mimeType = headers.match(/content-type:\s*([^\r\n]+)/i)?.[1]?.trim() || "";
      const end = Math.max(headersEnd + 4, next - 2);
      return { audio: body.subarray(headersEnd + 4, end), mimeType };
    }
    cursor = next;
  }
  throw new TranscriptionError("EMPTY_AUDIO", 422, "No audio was received.");
}

function uploadedAudio(req) {
  const contentType = req.get("content-type") || "";
  return contentType.toLowerCase().startsWith("multipart/form-data")
    ? multipartAudio(req.body, contentType)
    : { audio: req.body, mimeType: contentType };
}

router.post("/", (req, res, next) => rawAudio(req, res, (error) => {
  if (error?.type === "entity.too.large") return res.status(413).json({ success: false, code: "AUDIO_TOO_LARGE", error: "Audio exceeds the upload limit." });
  return error ? next(error) : next();
}), async (req, res) => {
  const startedAt = Date.now();
  let audio = null;
  try {
    const upload = uploadedAudio(req);
    audio = upload.audio;
    validateAudioInput({ audio, mimeType: upload.mimeType, durationSeconds: req.get("x-audio-duration-seconds") });
    const transcriber = req.app?.locals?.speechTranscriber || transcribeAudio;
    const result = await transcriber({ audio, mimeType: upload.mimeType, languageHint: req.get("x-patient-language"), durationSeconds: req.get("x-audio-duration-seconds") });
    return res.status(200).json({ success: true, transcript: result.transcript,
      detectedLanguage: result.language || null, provider: result.provider || null,
      latencyMs: Date.now() - startedAt });
  } catch (error) {
    const safe = error instanceof TranscriptionError ? error : new TranscriptionError("TRANSCRIPTION_FAILED", 502, "Voice transcription failed.");
    return res.status(safe.status).json({ success: false, code: safe.code, error: safe.message });
  } finally {
    console.info("Transcription endpoint operation", {
      backendReached: true,
      audioBytes: Buffer.isBuffer(audio) ? audio.length : 0,
      latencyMs: Date.now() - startedAt,
    });
    audio = null;
  }
});

export default router;
