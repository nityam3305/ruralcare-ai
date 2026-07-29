import express from "express";

import {
  createConversationFallback,
  generateConversationTurn,
} from "../services/conversationService.js";

import {
  SAFETY_NOTICE,
} from "../config/constants.js";

import {
  createTimer,
  roundDuration,
} from "../utils/timer.js";

const router =
  express.Router();

const MAX_MESSAGE_LENGTH =
  2000;

const MAX_HISTORY_LENGTH =
  30;

function cleanString(value) {
  return typeof value === "string"
    ? value.trim()
    : "";
}

function validateRequest(body) {
  const errors = [];

  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body)
  ) {
    return {
      valid: false,

      errors: [
        "Request body must be a JSON object.",
      ],
    };
  }

  if (
    !body.patient ||
    typeof body.patient !==
      "object" ||
    Array.isArray(body.patient)
  ) {
    errors.push(
      "Patient information is required."
    );
  }

  const language =
    cleanString(
      body.patient?.language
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
  - next question
  - extracted symptoms
  - completion status
*/
router.post(
  "/turn",
  async (req, res, next) => {
    const timer =
      createTimer();

    const validation =
      validateRequest(
        req.body
      );

    if (!validation.valid) {
      return res
        .status(400)
        .json({
          success: false,

          requestId:
            req.context
              ?.requestId ||
            null,

          error:
            "Invalid conversation request.",

          validationErrors:
            validation.errors,

          safetyNotice:
            SAFETY_NOTICE,
        });
    }

    const input = {
      patient:
        req.body.patient,

      patientMessage:
        cleanString(
          req.body.patientMessage
        ),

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
      const result =
        await generateConversationTurn(
          input
        );

      return res
        .status(200)
        .json({
          success: true,

          requestId:
            req.context
              ?.requestId ||
            null,

          aiAvailable: true,

          provider: "ollama",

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
        `[${req.context?.requestId || "no-request-id"}] Conversation AI unavailable:`,
        error.message
      );

      const fallback =
        createConversationFallback(
          input
        );

      return res
        .status(200)
        .json({
          success: true,

          requestId:
            req.context
              ?.requestId ||
            null,

          aiAvailable: false,

          provider:
            "deterministic-fallback",

          ...fallback,

          warning:
            "Local AI conversation is unavailable. The nurse can continue with manual text entry and symptom recording.",

          processingTimeMs:
            roundDuration(
              timer.elapsedMs()
            ),

          safetyNotice:
            SAFETY_NOTICE,
        });
    }
  }
);

export default router;