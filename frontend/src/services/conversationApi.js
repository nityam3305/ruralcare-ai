import { apiRequest } from "./apiClient";

const DEFAULT_TIMEOUT_MS = 60000;
const MAX_CONVERSATION_MESSAGES = 6;

function createApiError(
  message,
  status,
  data
) {
  const error = new Error(message);

  error.status = status;
  error.data = data;

  return error;
}

function cleanString(value) {
  return typeof value === "string"
    ? value.trim()
    : "";
}

function normalizeConversation(
  conversation
) {
  if (!Array.isArray(conversation)) {
    return [];
  }

  return conversation
    .map((message) => ({
      id:
        cleanString(message?.id) || null,

      role:
        message?.role === "assistant"
          ? "assistant"
          : "patient",

      content:
        cleanString(
          message?.content
        ) ||
        cleanString(
          message?.originalText
        ) ||
        cleanString(
          message?.message
        ) ||
        cleanString(
          message?.text
        ),

      questionKey:
        cleanString(
          message?.questionKey
        ) || null,

      questionType:
        cleanString(
          message?.questionType
        ) || null,

      timestamp:
        message?.timestamp || null,
    }))
    .filter(
      (message) =>
        message.content
    )
    .slice(
      -MAX_CONVERSATION_MESSAGES
    );
}

function normalizeSymptoms(
  symptoms
) {
  if (!Array.isArray(symptoms)) {
    return [];
  }

  return symptoms
    .filter(
      (symptom) =>
        symptom &&
        typeof symptom === "object"
    )
    .map((symptom) => ({
      id:
        cleanString(
          symptom.id
        ),

      name:
        cleanString(
          symptom.name
        ) || null,

      present:
        symptom.present !== false,

      duration:
        symptom.duration ?? null,

      severity:
        symptom.severity ?? null,

      confidence:
        typeof symptom.confidence ===
        "number"
          ? symptom.confidence
          : null,

      attributes:
        symptom.attributes &&
        typeof symptom.attributes ===
          "object" &&
        !Array.isArray(
          symptom.attributes
        )
          ? symptom.attributes
          : {},

      source:
        cleanString(symptom.source) || null,

      evidence:
        symptom.evidence ?? null,

      assertionHistory:
        Array.isArray(symptom.assertionHistory)
          ? symptom.assertionHistory
          : [],

      correctionCount:
        Number.isInteger(symptom.correctionCount)
          ? symptom.correctionCount
          : 0,
    }))
    .filter(
      (symptom) =>
        symptom.id
    );
}

function getPreferredLanguage(
  patient,
  language
) {
  return (
    cleanString(
      patient?.language
    ) ||
    cleanString(language) ||
    "English"
  );
}

/**
 * Sends one patient message to the adaptive symptom conversation backend.
 */
export async function sendConversationTurn({
  patient = {},
  vitals = {},
  patientMessage,
  conversation = [],
  existingSymptoms = [],
  conversationState = null,
  initialComplaintContext = null,
  messageSource = "typed",
  language = "English",
  signal = null,
}) {
  const cleanPatientMessage =
    cleanString(patientMessage);

  if (!cleanPatientMessage) {
    throw new Error(
      "Enter the patient's response before sending."
    );
  }

  const preferredLanguage =
    getPreferredLanguage(
      patient,
      language
    );

  const controller =
    new AbortController();
  let timedOut = false;
  const abortFromCaller = () => controller.abort(signal?.reason);
  if (signal?.aborted) abortFromCaller();
  else signal?.addEventListener?.("abort", abortFromCaller, { once: true });

  const configuredTimeout =
    Number(
      import.meta.env
        .VITE_CONVERSATION_TIMEOUT_MS
    );

  const timeoutMilliseconds =
    Number.isFinite(
      configuredTimeout
    ) &&
    configuredTimeout > 0
      ? configuredTimeout
      : DEFAULT_TIMEOUT_MS;

  const timeoutId =
    window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMilliseconds);

  try {
    const response = await apiRequest(
      "/api/conversation/turn",
      {
        method: "POST",

        headers: {
          "Content-Type":
            "application/json",
        },

        body: JSON.stringify({
          patient: {
            ...patient,

            language:
              preferredLanguage,
          },

          vitals:
            vitals &&
            typeof vitals ===
              "object"
              ? vitals
              : {},

          patientMessage:
            cleanPatientMessage,

          conversation:
            normalizeConversation(
              conversation
            ),

          existingSymptoms:
            normalizeSymptoms(
              existingSymptoms
            ),

          conversationState: conversationState && typeof conversationState === "object" ? conversationState : null,
          initialComplaintContext: initialComplaintContext && typeof initialComplaintContext === "object" ? initialComplaintContext : null,
          messageSource: messageSource === "voice" ? "voice" : "typed",

          language:
            preferredLanguage,
        }),

        signal:
          controller.signal,
      }
    );

    let data;

    try {
      data =
        await response.json();
    } catch {
      throw createApiError(
        "The backend returned an invalid response.",
        response.status,
        null
      );
    }

    if (!response.ok) {
      throw createApiError(
        data?.message ||
          data?.error ||
          "The conversation request failed.",
        response.status,
        data
      );
    }

    return {
      ...data,

      responseLanguage:
        data?.responseLanguage ||
        data?.metadata
          ?.responseLanguage ||
        preferredLanguage,

      assistantMessageEnglish:
        data?.assistantMessageEnglish ||
        data?.nextQuestionEnglish ||
        "",
    };
  } catch (error) {
    if (
      error.name === "AbortError"
    ) {
      if (!timedOut && signal?.aborted) throw error;
      throw new Error(
        `The AI took longer than ${Math.round(
          timeoutMilliseconds /
            1000
        )} seconds to respond. Please try again.`,
        { cause: error }
      );
    }

    if (
      error instanceof TypeError
    ) {
      throw new Error(
        "Unable to connect to the Rural Care AI backend. Make sure the backend is running on port 5000.",
        { cause: error }
      );
    }

    throw error;
  } finally {
    window.clearTimeout(
      timeoutId
    );
    signal?.removeEventListener?.("abort", abortFromCaller);
  }
}
