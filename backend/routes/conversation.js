import express from "express";

import {
  createConversationFallback,
  generateDevelopmentInterpreterTurn,
  generateConversationTurn,
} from "../services/conversationService.js";

import {
  CONVERSATIONAL_INTERPRETER_DEVELOPMENT_CONFIG,
  CONVERSATIONAL_INTERPRETER_OFFLINE_CONFIG,
  SAFETY_NOTICE,
} from "../config/constants.js";

import {
  createTimer,
  roundDuration,
} from "../utils/timer.js";

import {
  runConversationInterpreterShadow,
} from "../services/conversationalInterpreter.js";
import { extractSymptoms } from "../services/symptomExtractor.js";

const router = express.Router();

const MAX_MESSAGE_LENGTH = 2000;
const MAX_HISTORY_LENGTH = 30;
const MAX_EXISTING_SYMPTOMS = 30;
const MAX_INITIAL_COMPLAINT_LENGTH = 2000;

function cleanString(value) {
  return typeof value === "string"
    ? value.trim()
    : "";
}

function isObject(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

router.post("/initial-context", (req, res) => {
  const originalText = typeof req.body?.originalText === "string" ? req.body.originalText : "";
  const language = cleanString(req.body?.language);
  if (!originalText.trim() || originalText.length > MAX_INITIAL_COMPLAINT_LENGTH || !language) {
    return res.status(400).json({ success: false, error: "Invalid initial complaint context." });
  }
  const messageId = `initial-complaint-${Buffer.from(originalText).toString("base64url").slice(0, 24)}`;
  const { extractedSymptoms } = extractSymptoms({ patientMessage: originalText, messageId, timestamp: null });
  const findings = extractedSymptoms.map((symptom) => ({
    ...symptom, verified: false, source: "initial-complaint", displayStatus: "needs-verification",
    evidence: symptom.evidence ? { ...symptom.evidence, source: "initial-complaint" } : null,
    assertionHistory: Array.isArray(symptom.assertionHistory)
      ? symptom.assertionHistory.map((evidence) => ({ ...evidence, source: "initial-complaint" })) : [],
  }));
  return res.status(200).json({ success: true, context: {
    source: "initial-complaint", originalText, translatedText: null, language, findings, verified: false, extractionStatus: "complete",
  } });
});

function validateRequest(body) {
  const errors = [];

  if (!isObject(body)) {
    return {
      valid: false,
      errors: [
        "Request body must be a JSON object.",
      ],
    };
  }

  if (!isObject(body.patient)) {
    errors.push(
      "Patient information is required."
    );
  }

  const language = cleanString(
    body.patient?.language ??
      body.language
  );

  if (!language) {
    errors.push(
      "Patient language is required."
    );
  }

  const patientMessage =
    cleanString(
      body.patientMessage
    );

  if (!patientMessage) {
    errors.push(
      "Patient message is required."
    );
  } else if (
    patientMessage.length >
    MAX_MESSAGE_LENGTH
  ) {
    errors.push(
      `Patient message must not exceed ${MAX_MESSAGE_LENGTH} characters.`
    );
  }

  if (
    body.vitals !== undefined &&
    !isObject(body.vitals)
  ) {
    errors.push(
      "Patient vitals must be a JSON object."
    );
  }

  if (
    body.conversation !==
      undefined &&
    !Array.isArray(
      body.conversation
    )
  ) {
    errors.push(
      "Conversation history must be an array."
    );
  }

  if (
    Array.isArray(
      body.conversation
    ) &&
    body.conversation.length >
      MAX_HISTORY_LENGTH
  ) {
    errors.push(
      `Conversation history must not exceed ${MAX_HISTORY_LENGTH} messages.`
    );
  }

  if (
    body.existingSymptoms !==
      undefined &&
    !Array.isArray(
      body.existingSymptoms
    )
  ) {
    errors.push(
      "Existing symptoms must be an array."
    );
  }

  if (
    Array.isArray(
      body.existingSymptoms
    ) &&
    body.existingSymptoms.length >
      MAX_EXISTING_SYMPTOMS
  ) {
    errors.push(
      `Existing symptoms must not exceed ${MAX_EXISTING_SYMPTOMS} entries.`
    );
  }

  return {
    valid:
      errors.length === 0,

    errors,
  };
}

/*
  POST /api/conversation/turn

  Processes one patient message and returns:
  - English translation
  - extracted symptoms
  - deterministic red flags
  - next question
  - completion status
*/
router.post(
  "/turn",
  async (req, res, next) => {
    const timer =
      createTimer();

    const requestId =
      req.context?.requestId ||
      null;

    const validation =
      validateRequest(
        req.body
      );

    if (!validation.valid) {
      return res
        .status(400)
        .json({
          success: false,

          requestId,

          error:
            "Invalid conversation request.",

          validationErrors:
            validation.errors,

          safetyNotice:
            SAFETY_NOTICE,
        });
    }

    const selectedLanguage =
      cleanString(
        req.body.patient
          ?.language ??
          req.body.language
      ) ||
      "English";

    const input = {
      patient: {
        ...req.body.patient,

        language:
          selectedLanguage,
      },

      vitals:
        isObject(
          req.body.vitals
        )
          ? req.body.vitals
          : {},

      patientMessage:
        cleanString(
          req.body.patientMessage
        ),

      language:
        selectedLanguage,

      conversation:
        Array.isArray(
          req.body.conversation
        )
          ? req.body.conversation
          : [],

      existingSymptoms:
        Array.isArray(
          req.body.existingSymptoms
        )
          ? req.body.existingSymptoms
          : [],
    };

    try {
      const offlineInterpreterEnabled =
        CONVERSATIONAL_INTERPRETER_OFFLINE_CONFIG.enabled;
      const developmentInterpreterEnabled =
        CONVERSATIONAL_INTERPRETER_DEVELOPMENT_CONFIG.enabled;

      const injectedTurnGenerator = req.app?.locals?.conversationTurnGenerator;
      const result = injectedTurnGenerator
        ? await injectedTurnGenerator(input, {
            offlineInterpreterEnabled,
            developmentInterpreterEnabled,
          })
        : offlineInterpreterEnabled
        ? await generateDevelopmentInterpreterTurn(input, {
            timeoutMs: CONVERSATIONAL_INTERPRETER_OFFLINE_CONFIG.timeoutMs,
            provider: "ollama",
          })
        : developmentInterpreterEnabled
        ? await generateDevelopmentInterpreterTurn(input, {
            timeoutMs: CONVERSATIONAL_INTERPRETER_DEVELOPMENT_CONFIG.timeoutMs,
            provider: CONVERSATIONAL_INTERPRETER_DEVELOPMENT_CONFIG.provider,
          })
        : await generateConversationTurn(input);

      if (!offlineInterpreterEnabled && !developmentInterpreterEnabled) {
        await runConversationInterpreterShadow({
          input,
          productionResult: result,
          requestId,
        });
      }

      return res
        .status(200)
        .json({
          success: true,

          requestId,

          aiAvailable:
            result.metadata?.source !==
            "deterministic-fallback",

          provider:
            result.metadata?.source ||
            "unknown",

          ...result,

          processingTimeMs:
            roundDuration(
              timer.elapsedMs()
            ),

          safetyNotice:
            SAFETY_NOTICE,
        });
    } catch (error) {
      console.error(
        `[${requestId || "no-request-id"}] Conversation AI unavailable:`,
        error
      );

      try {
        const fallback =
          await createConversationFallback(
            input
          );

        if (!CONVERSATIONAL_INTERPRETER_OFFLINE_CONFIG.enabled &&
            !CONVERSATIONAL_INTERPRETER_DEVELOPMENT_CONFIG.enabled) {
          await runConversationInterpreterShadow({
            input,
            productionResult: fallback,
            requestId,
          });
        }

        return res
          .status(200)
          .json({
            success: true,

            requestId,

            aiAvailable: false,

            provider:
              "deterministic-fallback",

            ...fallback,

            warning:
              "AI extraction is temporarily unavailable. The nurse can continue with manual text entry and symptom recording.",

            processingTimeMs:
              roundDuration(
                timer.elapsedMs()
              ),

            safetyNotice:
              SAFETY_NOTICE,
          });
      } catch (
        fallbackError
      ) {
        console.error(
          `[${requestId || "no-request-id"}] Conversation fallback failed:`,
          fallbackError
        );

        return next(
          fallbackError
        );
      }
    }
  }
);

export default router;
