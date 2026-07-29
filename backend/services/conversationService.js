import {
  OLLAMA_CONFIG,
} from "../config/constants.js";

const MAX_HISTORY_MESSAGES = 20;

function cleanString(value) {
  return typeof value === "string"
    ? value.trim()
    : "";
}

function cleanStringArray(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map(cleanString)
    .filter(Boolean);
}

function normalizeSymptoms(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((symptom) => {
      if (
        typeof symptom === "string"
      ) {
        return {
          name: symptom.trim(),
          confidence: 75,
          status: "needs-verification",
          evidence: "",
        };
      }

      if (
        !symptom ||
        typeof symptom !== "object"
      ) {
        return null;
      }

      const name = cleanString(
        symptom.name
      );

      if (!name) {
        return null;
      }

      const rawConfidence = Number(
        symptom.confidence
      );

      const confidence =
        Number.isFinite(rawConfidence)
          ? Math.min(
              100,
              Math.max(
                0,
                Math.round(
                  rawConfidence
                )
              )
            )
          : 70;

      const suppliedStatus =
        cleanString(
          symptom.status
        ).toLowerCase();

      const status =
        suppliedStatus ===
        "confirmed"
          ? "confirmed"
          : "needs-verification";

      return {
        name,
        confidence,
        status,
        evidence: cleanString(
          symptom.evidence
        ),
      };
    })
    .filter(Boolean);
}

function extractJSON(text) {
  if (!text) {
    throw new Error(
      "Ollama returned an empty conversation response."
    );
  }

  const cleaned = String(text)
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const start =
      cleaned.indexOf("{");

    const end =
      cleaned.lastIndexOf("}");

    if (
      start === -1 ||
      end === -1 ||
      end <= start
    ) {
      throw new Error(
        "Ollama conversation response did not contain valid JSON."
      );
    }

    return JSON.parse(
      cleaned.slice(
        start,
        end + 1
      )
    );
  }
}

async function fetchWithTimeout(
  url,
  options = {},
  timeoutMs =
    OLLAMA_CONFIG.requestTimeoutMs
) {
  const controller =
    new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    timeoutMs
  );

  try {
    return await fetch(url, {
      ...options,
      signal:
        controller.signal,
    });
  } catch (error) {
    if (
      error.name ===
      "AbortError"
    ) {
      throw new Error(
        `Local AI conversation timed out after ${timeoutMs} ms.`
      );
    }

    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function formatHistory(
  messages = []
) {
  if (!Array.isArray(messages)) {
    return "No previous conversation.";
  }

  const safeMessages =
    messages
      .slice(
        -MAX_HISTORY_MESSAGES
      )
      .map((message) => {
        const role =
          message?.role ===
          "assistant"
            ? "Assistant"
            : "Patient";

        const text =
          cleanString(
            message?.originalText ||
              message?.text
          );

        return text
          ? `${role}: ${text}`
          : null;
      })
      .filter(Boolean);

  return (
    safeMessages.join("\n") ||
    "No previous conversation."
  );
}

function formatExistingSymptoms(
  symptoms = []
) {
  const normalized =
    normalizeSymptoms(
      symptoms
    );

  if (
    normalized.length === 0
  ) {
    return "None recorded yet.";
  }

  return normalized
    .map(
      (symptom) =>
        `- ${symptom.name} | status: ${symptom.status} | confidence: ${symptom.confidence}%`
    )
    .join("\n");
}

function buildConversationPrompt({
  patient,
  patientMessage,
  conversation,
  existingSymptoms,
}) {
  return `
You are RuralCare's multilingual symptom-conversation assistant.

You support a nurse conducting an assessment in a rural clinic.

You are NOT a doctor.

You must NOT:
- diagnose a disease,
- suggest a possible disease,
- prescribe medicine,
- recommend doses,
- assign a triage priority,
- alter a triage priority,
- provide treatment instructions,
- invent symptoms or patient history.

Your role is limited to:
1. Understanding the patient's latest message.
2. Translating it into clear English.
3. Extracting symptoms explicitly supported by the patient's words.
4. Asking exactly one concise follow-up question.
5. Marking uncertain symptoms for nurse verification.

PATIENT DETAILS

Name:
${cleanString(
  patient?.patientName
) || "Not provided"}

Age:
${patient?.age ?? "Not provided"}

Gender:
${cleanString(
  patient?.gender
) || "Not provided"}

Preferred language:
${cleanString(
  patient?.language
) || "English"}

Initial notes:
${cleanString(
  patient?.notes
) || "None"}

PREVIOUS CONVERSATION

${formatHistory(
  conversation
)}

EXISTING EXTRACTED SYMPTOMS

${formatExistingSymptoms(
  existingSymptoms
)}

LATEST PATIENT MESSAGE

${cleanString(
  patientMessage
)}

RULES

- Respond to the patient in their preferred language.
- Also provide an English translation of your response.
- Ask only one question.
- The question should clarify onset, duration, severity, progression, current presence, or a reported red-flag symptom.
- Do not ask unrelated medical-history questions.
- Do not ask about chest pain unless the patient mentioned chest pain or a related symptom.
- Do not ask about travel or infectious exposure.
- Do not assume a symptom is confirmed merely because it is possible.
- Use status "confirmed" only when the patient's statement clearly reports the symptom.
- Use status "needs-verification" when the meaning is uncertain or indirect.
- Confidence must be an integer from 0 to 100.
- Do not include markdown.
- Return only valid JSON.

OUTPUT FORMAT

{
  "patientMessageEnglish": "Accurate English translation of the patient's latest message.",
  "assistantMessage": "One concise follow-up question in the patient's preferred language.",
  "assistantMessageEnglish": "English translation of the follow-up question.",
  "extractedSymptoms": [
    {
      "name": "Canonical English symptom name",
      "confidence": 0,
      "status": "confirmed or needs-verification",
      "evidence": "Short phrase from the patient's message supporting this extraction"
    }
  ],
  "conversationComplete": false,
  "completionReason": ""
}

Set "conversationComplete" to true only when:
- the main complaint is understood,
- symptom onset or duration has been addressed,
- severity or progression has been addressed,
- breathing difficulty has been asked about or reported,
- and at least one symptom has been extracted.

When conversationComplete is true, assistantMessage may be a short closing statement instead of a question.
`;
}

function buildFallbackResponse({
  patientMessage,
  language,
}) {
  return {
    patientMessageEnglish:
      cleanString(
        patientMessage
      ),

    assistantMessage:
      language === "Gujarati"
        ? "આ લક્ષણો ક્યારે શરૂ થયા અને શું તે વધુ ખરાબ થઈ રહ્યા છે?"
        : language === "Hindi"
          ? "ये लक्षण कब शुरू हुए और क्या ये बढ़ रहे हैं?"
          : "When did these symptoms begin, and are they getting worse?",

    assistantMessageEnglish:
      "When did these symptoms begin, and are they getting worse?",

    extractedSymptoms: [],

    conversationComplete:
      false,

    completionReason:
      "",

    metadata: {
      provider:
        "deterministic-fallback",

      model: null,

      fallback: true,
    },
  };
}

export async function generateConversationTurn({
  patient,
  patientMessage,
  conversation = [],
  existingSymptoms = [],
}) {
  const prompt =
    buildConversationPrompt({
      patient,
      patientMessage,
      conversation,
      existingSymptoms,
    });

  const response =
    await fetchWithTimeout(
      `${OLLAMA_CONFIG.url}/api/generate`,
      {
        method: "POST",

        headers: {
          "Content-Type":
            "application/json",

          Accept:
            "application/json",
        },

        body: JSON.stringify({
          model:
            OLLAMA_CONFIG.model,

          prompt,

          stream: false,

          format: "json",

          options: {
            temperature: 0.1,

            top_p: 0.85,
          },
        }),
      }
    );

  if (!response.ok) {
    const errorText =
      await response.text();

    throw new Error(
      `Ollama conversation generation failed with status ${response.status}: ${errorText}`
    );
  }

  const data =
    await response.json();

  if (!data.response) {
    throw new Error(
      "Ollama returned no conversation content."
    );
  }

  const parsed =
    extractJSON(
      data.response
    );

  const assistantMessage =
    cleanString(
      parsed.assistantMessage
    );

  const assistantMessageEnglish =
    cleanString(
      parsed.assistantMessageEnglish
    );

  if (!assistantMessage) {
    throw new Error(
      "Ollama returned no assistant message."
    );
  }

  return {
    patientMessageEnglish:
      cleanString(
        parsed.patientMessageEnglish
      ) ||
      cleanString(
        patientMessage
      ),

    assistantMessage,

    assistantMessageEnglish:
      assistantMessageEnglish ||
      assistantMessage,

    extractedSymptoms:
      normalizeSymptoms(
        parsed.extractedSymptoms
      ),

    conversationComplete:
      parsed.conversationComplete ===
      true,

    completionReason:
      cleanString(
        parsed.completionReason
      ),

    metadata: {
      provider: "ollama",

      model:
        OLLAMA_CONFIG.model,

      fallback: false,

      totalDuration:
        data.total_duration ??
        null,

      loadDuration:
        data.load_duration ??
        null,

      promptEvaluationCount:
        data.prompt_eval_count ??
        null,

      evaluationCount:
        data.eval_count ??
        null,
    },
  };
}

export function createConversationFallback(
  input
) {
  return buildFallbackResponse({
    patientMessage:
      input.patientMessage,

    language:
      cleanString(
        input.patient?.language
      ),
  });
}