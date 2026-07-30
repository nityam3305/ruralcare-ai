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
 questionType:
 cleanString(message.questionType) || null,
 }))
 .filter((message) => message.content);
}
function normalizeSymptoms(symptoms) {
 if (!Array.isArray(symptoms)) {
 return [];
 }
 return symptoms
 .filter(isObject)
 .map((symptom) => {
 const symptomId = cleanString(symptom.id);
 return {
 id: symptomId,
 name:
 cleanString(symptom.name) ||
 cleanString(
 SYMPTOM_CATALOG[symptomId]?.displayName
 ) ||
 symptomId,
 present: symptom.present !== false,
 duration:
 symptom.duration === null ||
 symptom.duration === undefined
 ? null
 : cleanString(symptom.duration) || null,
 severity:
 symptom.severity === null ||
 symptom.severity === undefined
 ? null
 : cleanString(symptom.severity) || null,
 confidence:
 typeof symptom.confidence === "number"
 ? symptom.confidence
 : null,
 attributes: isObject(symptom.attributes)
 ? symptom.attributes
 : {},
 };
 })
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
 const preferredLanguage =
 cleanString(safePatient.language) ||
 cleanString(language) ||
 "English";
 return `
You are the language-understanding and symptom-extraction component of a rural healthcare triage assistant.
YOUR RESPONSIBILITIES
1. Detect the main language used in the patient's latest message.
2. Translate the patient's latest message into English.
3. Extract only symptoms supported by the supplied symptom catalog.
4. Extract symptom details such as duration, severity, and attributes.
5. Identify whether the latest message answers the most recent assistant question.
6. Return exactly one valid JSON object.
STRICT SAFETY LIMITS
You must not:
- diagnose a disease
- predict a disease
- recommend medication
- recommend treatment
- provide medical advice
- assign triage priority
- evaluate red flags
- choose the next question
- generate an assistant reply
- invent symptoms or clinical facts
- include markdown
- include text outside the JSON object
The deterministic backend independently evaluates red flags, selects the next question, and decides when symptom collection is complePATIENT DETAILS
${stringify({
 name: safePatient.name ?? null,
 age: safePatient.age ?? null,
 gender: safePatient.gender ?? null,
 preferredLanguage,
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
 "detectedLanguage": "Gujarati",
 "patientReplyEnglish": "I have had a fever for three days.",
 "symptoms": [
 {
 "id": "fever",
 "present": true,
 "duration": "3 days",
 "severity": null,
 "confidence": 0.96,
 "attributes": {}
 }
 ],
 "answeredInformation": [
 {
 "symptomId": "fever",
 "field": "duration",
 "value": "3 days"
 }
 ],
 "conversationComplete": false,
 "confidence": 0.96
}
JSON RULES
- Return every top-level field shown above.
- Return valid JSON only.
- Use double quotes for JSON keys and strings.
- Do not use trailing commas.
- Do not wrap the JSON in Markdown.
- Use empty arrays when nothing is extracted.
- Use null for unknown optional values.
- Confidence values must be between 0 and 1.
LANGUAGE RULES
- Detect the language primarily from the latest patient message.
- Return the language name in English.
- If the message mixes languages, return the main language.
- If uncertain, use the patient's preferred language.
- patientReplyEnglish must faithfully translate only the latest patient message.
- Do not add facts that the patient did not state.
SYMPTOM RULES
- Use only IDs listed in SUPPORTED SYMPTOMS.
- Never invent a symptom ID.
- Include symptoms clearly reported or clearly denied in the latest message.
- Use "present": false only when the patient clearly denies a symptom.
- Do not mark an unmentioned symptom as absent.
- Do not copy details from one symptom to another.
- Translate durations into concise English, such as "3 days" or "since yesterday".
- Severity should normally be "mild", "moderate", "severe", or null.
- attributes must always be an object.
ANSWERED INFORMATION RULES
- Use answeredInformation only when the latest message answers the most recent assistant question.
- Use the most recent assistant questionKey.
- For "fever:duration", return:
 {
 "symptomId": "fever",
 "field": "duration",
 "value": "3 days"
 }
- Return booleans for clear yes-or-no answers when appropriate.
- Do not infer an answer from silence.
CONVERSATION COMPLETE RULE
- Always return false.
- The deterministic backend alone decides completion.
Return only the valid JSON object.
`.trim();
}