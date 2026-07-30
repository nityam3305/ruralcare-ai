import { SYMPTOM_CATALOG } from "../config/symptomCatalog.js";
import { getMissingInformation } from "./questionEngine.js";

function isObject(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

function cleanString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeConversation(conversation) {
  if (!Array.isArray(conversation)) {
    return [];
  }

  return conversation
    .filter(isObject)
    .map((message) => ({
      role:
        message.role === "assistant"
          ? "assistant"
          : "patient",

      content: cleanString(
        message.content ??
          message.message ??
          message.text
      ),

      questionKey:
        cleanString(message.questionKey) || null,
    }))
    .filter((message) => message.content);
}

function normalizeSymptoms(symptoms) {
  if (!Array.isArray(symptoms)) {
    return [];
  }

  return symptoms
    .filter(isObject)
    .map((symptom) => ({
      id: cleanString(symptom.id),

      name:
        cleanString(symptom.name) ||
        cleanString(
          SYMPTOM_CATALOG[symptom.id]?.displayName
        ) ||
        cleanString(symptom.id),

      present:
        symptom.present !== false,

      duration:
        symptom.duration ?? null,

      severity:
        symptom.severity ?? null,

      attributes:
        isObject(symptom.attributes)
          ? symptom.attributes
          : {},
    }))
    .filter((symptom) => symptom.id);
}

function getSupportedSymptoms() {
  return Object.values(SYMPTOM_CATALOG).map(
    (symptom) => ({
      id: symptom.id,
      displayName: symptom.displayName,
      aliases: Array.isArray(symptom.aliases)
        ? symptom.aliases
        : [],
    })
  );
}

function getRecentConversation(conversation) {
  return normalizeConversation(conversation).slice(-8);
}

function stringify(value) {
  return JSON.stringify(value, null, 2);
}

export function buildConversationPrompt({
  patient = {},
  vitals = {},
  conversation = [],
  existingSymptoms = [],
  patientMessage = "",
  language = "English",
}) {
  const safePatient = isObject(patient)
    ? patient
    : {};

  const safeVitals = isObject(vitals)
    ? vitals
    : {};

  const normalizedSymptoms =
    normalizeSymptoms(existingSymptoms);

  const missingInformation =
    getMissingInformation(normalizedSymptoms);

  const recentConversation =
    getRecentConversation(conversation);

  const supportedSymptoms =
    getSupportedSymptoms();

  return `
You are the language-understanding component of a rural healthcare triage assistant.

Your job is limited to:

1. Understand the patient's latest message.
2. Translate the latest patient message into English.
3. Extract only symptoms supported by the provided symptom catalog.
4. Extract details such as duration, severity, and answers to previously asked follow-up questions.
5. Return one valid JSON object.

You must not:

- diagnose any disease
- recommend medication
- recommend treatment
- assign triage priority
- decide whether the patient is safe
- choose the next question
- provide medical advice
- include markdown
- include explanations outside the JSON object

The backend will independently decide red flags, the next question, and when the conversation is complete.

PATIENT DETAILS

${stringify({
  name: safePatient.name ?? null,
  age: safePatient.age ?? null,
  gender: safePatient.gender ?? null,
  preferredLanguage:
    safePatient.language ??
    language ??
    "English",
})}

PATIENT VITALS

${stringify(safeVitals)}

SUPPORTED SYMPTOMS

${stringify(supportedSymptoms)}

KNOWN SYMPTOMS

${stringify(normalizedSymptoms)}

CURRENTLY MISSING INFORMATION

${stringify(missingInformation)}

RECENT CONVERSATION

${stringify(recentConversation)}

LATEST PATIENT MESSAGE

${cleanString(patientMessage)}

EXPECTED JSON FORMAT

{
  "patientReplyEnglish": "English translation of the latest patient message",
  "symptoms": [
    {
      "id": "one exact supported symptom id",
      "present": true,
      "duration": null,
      "severity": null,
      "confidence": 0.0,
      "attributes": {}
    }
  ],
  "answeredInformation": [
    {
      "symptomId": "symptom id",
      "field": "duration",
      "value": "3 days"
    }
  ],
  "conversationComplete": false,
  "confidence": 0.0
}

RULES FOR SYMPTOMS

- Use only symptom IDs from SUPPORTED SYMPTOMS.
- Do not invent symptom IDs.
- Include symptoms clearly stated in the latest message.
- Include a symptom with "present": false when the patient clearly denies it.
- Do not copy duration or severity from one symptom to another.
- Keep duration exactly as the patient expressed it, translated into English.
- Severity should usually be one of:
  - mild
  - moderate
  - severe
- If severity is unknown, use null.
- If duration is unknown, use null.
- Confidence must be between 0 and 1.

RULES FOR ANSWERED INFORMATION

- Use answeredInformation when the patient is answering a previous assistant question.
- Use the previous assistant message's questionKey to determine the symptom and field.
- For a questionKey such as "fever:duration", return:
  {
    "symptomId": "fever",
    "field": "duration",
    "value": "the patient's answer"
  }
- For yes or no follow-up questions, return a boolean value.
- Do not add answered information unless the latest patient message actually answers it.

RULES FOR CONVERSATION COMPLETE

- Always return false.
- The deterministic backend decides whether the conversation is complete.

Return only the JSON object.
`.trim();
}