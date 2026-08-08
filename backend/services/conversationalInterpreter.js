import Groq from "groq-sdk";

import {
  CONVERSATIONAL_INTERPRETER_CONFIG,
  OLLAMA_CONFIG,
} from "../config/constants.js";
import { SYMPTOM_CATALOG } from "../config/symptomCatalog.js";
import { validateFieldAnswer } from "./answerValidator.js";

const INTERACTION_TYPES = new Set([
  "answer", "new_information", "correction", "denial",
  "patient_question", "confusion", "question_echo", "refusal", "unknown",
]);
const ASSERTION_STATES = new Set(["present", "denied", "uncertain", "unknown"]);
const SEVERITIES = new Set(["mild", "moderate", "severe"]);
const FORBIDDEN_FIELDS = new Set([
  "diagnosis", "differentialDiagnosis", "treatment", "medication",
  "triage", "priority", "redFlags", "disposition",
]);
const ROOT_FIELDS = new Set([
  "schemaVersion", "detectedLanguage", "englishMeaning", "interactionType",
  "questionReference", "symptomAssertions", "corrections", "reply",
  "needsClarification", "confidence",
]);
const QUESTION_FIELDS = new Set(["questionKey", "isEcho", "answersQuestion"]);
const ASSERTION_FIELDS = new Set([
  "symptomId", "status", "duration", "severity", "attributes",
]);
const CORRECTION_FIELDS = new Set(["symptomId", "from", "to", "evidenceText"]);
const REPLY_FIELDS = new Set(["gujarati", "english"]);
const V2_ROOT_FIELDS = new Set([
  ...ROOT_FIELDS, "interactionSignals", "questionAnswer", "unmappedFindings",
]);
const SIGNAL_FIELDS = new Set([
  "answer", "newInformation", "correction", "denial", "patientQuestion",
  "confusion", "questionEcho", "refusal", "unknown",
]);
const UNMAPPED_FIELDS = new Set([
  "category", "originalText", "englishMeaning", "reason", "confidence",
]);
const QUESTION_ANSWER_FIELDS = new Set([
  "questionKey", "answerType", "value", "evidenceText",
]);
const ANSWER_TYPES = new Set([
  "duration", "severity", "boolean", "frequency", "categorical_attribute",
  "text_attribute", "additional_symptoms",
]);
const BOOLEAN_FOLLOW_UP_FIELDS = new Set([
  "blood", "walkingDifficulty", "atRest", "radiation", "suddenOnset", "fainting",
]);
const STRICT_GROQ_MODELS = new Set([
  "openai/gpt-oss-20b",
  "openai/gpt-oss-120b",
]);

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function cleanString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function clone(value) {
  return value === undefined ? undefined : structuredClone(value);
}

function warning(code, path, details = {}) {
  return { code, path, ...details };
}

function checkFields(object, allowed, path, warnings) {
  for (const field of Object.keys(object)) {
    const fieldPath = path ? `${path}.${field}` : field;
    if (FORBIDDEN_FIELDS.has(field)) {
      warnings.push(warning("FORBIDDEN_FIELD", fieldPath, { field }));
    } else if (!allowed.has(field)) {
      warnings.push(warning("UNKNOWN_FIELD", fieldPath, { field }));
    }
  }
}

function checkForbiddenNestedFields(value, path, warnings) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => checkForbiddenNestedFields(item, `${path}[${index}]`, warnings));
    return;
  }
  if (!isObject(value)) return;
  for (const [field, nestedValue] of Object.entries(value)) {
    const fieldPath = path ? `${path}.${field}` : field;
    if (FORBIDDEN_FIELDS.has(field)) {
      warnings.push(warning("FORBIDDEN_FIELD", fieldPath, { field }));
    }
    checkForbiddenNestedFields(nestedValue, fieldPath, warnings);
  }
}

function currentState(symptom) {
  if (!symptom) return "unknown";
  if (symptom.present === true) return "present";
  if (symptom.present === false) return "denied";
  return "uncertain";
}

function validateInterpreterV1(raw, {
  allowedSymptomIds = Object.keys(SYMPTOM_CATALOG),
  currentSymptoms = [],
  latestPatientMessage = "",
  recentConversation = [],
  currentUnresolvedQuestion = null,
} = {}) {
  const warnings = [];
  if (!isObject(raw)) {
    return { status: "rejected", interpretation: null, warnings: [warning("INVALID_ROOT", "$")] };
  }
  checkFields(raw, ROOT_FIELDS, "", warnings);
  const allowedIds = new Set(allowedSymptomIds);
  const symptomsById = new Map(currentSymptoms.map((item) => [item?.id, item]));

  if (raw.schemaVersion !== 1) {
    warnings.push(warning("INVALID_SCHEMA_VERSION", "schemaVersion"));
  }
  if (!INTERACTION_TYPES.has(raw.interactionType)) {
    warnings.push(warning("INVALID_INTERACTION_TYPE", "interactionType", { observed: raw.interactionType }));
  }
  if (!isObject(raw.questionReference)) {
    warnings.push(warning("INVALID_QUESTION_REFERENCE", "questionReference"));
  } else {
    checkFields(raw.questionReference, QUESTION_FIELDS, "questionReference", warnings);
    if (raw.questionReference.questionKey !== null && !cleanString(raw.questionReference.questionKey)) {
      warnings.push(warning("INVALID_QUESTION_KEY", "questionReference.questionKey"));
    }
    const assistantQuestionKeys = new Set(
      recentConversation
        .filter((message) => message?.role === "assistant")
        .map((message) => cleanString(message?.questionKey))
        .filter(Boolean)
    );
    const referencedKey = cleanString(raw.questionReference.questionKey);
    if (referencedKey && !assistantQuestionKeys.has(referencedKey)) {
      warnings.push(warning("QUESTION_KEY_NOT_IN_CONTEXT", "questionReference.questionKey", { observed: referencedKey }));
    }
    if (raw.questionReference.answersQuestion === true) {
      const currentKey = cleanString(currentUnresolvedQuestion?.questionKey);
      if (!currentKey || referencedKey !== currentKey) {
        warnings.push(warning("ANSWER_NOT_FOR_CURRENT_QUESTION", "questionReference.answersQuestion"));
      }
    }
    if (typeof raw.questionReference.isEcho !== "boolean" ||
        typeof raw.questionReference.answersQuestion !== "boolean") {
      warnings.push(warning("INVALID_QUESTION_FLAGS", "questionReference"));
    }
  }
  if (!Array.isArray(raw.symptomAssertions)) {
    warnings.push(warning("INVALID_ASSERTIONS", "symptomAssertions"));
  } else {
    raw.symptomAssertions.forEach((item, index) => {
      const path = `symptomAssertions[${index}]`;
      if (!isObject(item)) return warnings.push(warning("INVALID_ASSERTION", path));
      checkFields(item, ASSERTION_FIELDS, path, warnings);
      if (!allowedIds.has(item.symptomId)) {
        warnings.push(warning("UNKNOWN_SYMPTOM_ID", `${path}.symptomId`, { observed: item.symptomId }));
      }
      if (!ASSERTION_STATES.has(item.status)) {
        warnings.push(warning("INVALID_ASSERTION_STATE", `${path}.status`, { observed: item.status }));
      }
      if (item.duration !== null && !cleanString(item.duration)) {
        warnings.push(warning("INVALID_DURATION", `${path}.duration`));
      }
      if (item.severity !== null && !SEVERITIES.has(item.severity)) {
        warnings.push(warning("INVALID_SEVERITY", `${path}.severity`, { observed: item.severity }));
      }
      if (!isObject(item.attributes)) warnings.push(warning("INVALID_ATTRIBUTES", `${path}.attributes`));
      else checkForbiddenNestedFields(item.attributes, `${path}.attributes`, warnings);
    });
  }
  if (!Array.isArray(raw.corrections)) {
    warnings.push(warning("INVALID_CORRECTIONS", "corrections"));
  } else {
    raw.corrections.forEach((item, index) => {
      const path = `corrections[${index}]`;
      if (!isObject(item)) return warnings.push(warning("INVALID_CORRECTION", path));
      checkFields(item, CORRECTION_FIELDS, path, warnings);
      if (!allowedIds.has(item.symptomId)) {
        warnings.push(warning("UNKNOWN_SYMPTOM_ID", `${path}.symptomId`, { observed: item.symptomId }));
      }
      if (!ASSERTION_STATES.has(item.from) || !ASSERTION_STATES.has(item.to) || item.from === item.to) {
        warnings.push(warning("INVALID_CORRECTION_TRANSITION", path));
      }
      const actualFrom = currentState(symptomsById.get(item.symptomId));
      if (item.from !== actualFrom) {
        warnings.push(warning("CORRECTION_FROM_MISMATCH", `${path}.from`, { observed: item.from, expected: actualFrom }));
      }
      if (!cleanString(item.evidenceText) || !cleanString(latestPatientMessage).includes(cleanString(item.evidenceText))) {
        warnings.push(warning("UNSUPPORTED_CORRECTION_EVIDENCE", `${path}.evidenceText`));
      }
    });
  }
  if (!isObject(raw.reply)) {
    warnings.push(warning("INVALID_REPLY", "reply"));
  } else {
    checkFields(raw.reply, REPLY_FIELDS, "reply", warnings);
    if (!cleanString(raw.reply.gujarati)) warnings.push(warning("MISSING_GUJARATI_REPLY", "reply.gujarati"));
    if (!cleanString(raw.reply.english)) warnings.push(warning("MISSING_ENGLISH_REPLY", "reply.english"));
  }
  if (typeof raw.needsClarification !== "boolean") {
    warnings.push(warning("INVALID_CLARIFICATION_FLAG", "needsClarification"));
  }
  if (!Number.isFinite(raw.confidence) || raw.confidence < 0 || raw.confidence > 1) {
    warnings.push(warning("INVALID_CONFIDENCE", "confidence"));
  }
  if (!cleanString(raw.detectedLanguage)) warnings.push(warning("MISSING_LANGUAGE", "detectedLanguage"));
  if (!cleanString(raw.englishMeaning)) warnings.push(warning("MISSING_ENGLISH_MEANING", "englishMeaning"));

  return warnings.length
    ? { status: "rejected", interpretation: null, warnings }
    : { status: "valid", interpretation: clone(raw), warnings: [] };
}

function followUpTarget(questionKey) {
  const parts = cleanString(questionKey).split(":");
  if (parts.length !== 3 || parts[0] !== "symptom") return null;
  const [, symptomId, field] = parts;
  const symptom = SYMPTOM_CATALOG[symptomId];
  if (!symptom || !(symptom.followUps || []).some((item) => item.field === field)) return null;
  return { symptomId, field };
}

function expectedAnswerType(questionKey) {
  if (questionKey === "general:additionalSymptoms") return "additional_symptoms";
  const target = followUpTarget(questionKey);
  if (!target) return null;
  if (["duration", "severity", "frequency"].includes(target.field)) return target.field;
  if (BOOLEAN_FOLLOW_UP_FIELDS.has(target.field)) return "boolean";
  if (target.field === "type") return "categorical_attribute";
  return "text_attribute";
}

function answerValueValidation({ answerType, value, evidenceText, questionKey }) {
  if (answerType === "additional_symptoms") {
    if (questionKey !== "general:additionalSymptoms" || typeof value !== "boolean") return false;
    return validateFieldAnswer({ field: "blood", patientText: evidenceText }).value === value;
  }
  const target = followUpTarget(questionKey);
  if (!target || expectedAnswerType(questionKey) !== answerType) return false;
  if (answerType === "frequency" && (!Number.isInteger(value) || value < 0)) return false;
  if (answerType === "boolean" && typeof value !== "boolean") return false;
  if (["duration", "severity", "categorical_attribute", "text_attribute"].includes(answerType) &&
      !cleanString(value)) return false;
  const validated = validateFieldAnswer({
    field: target.field,
    patientText: evidenceText,
  });
  return validated.valid && Object.is(validated.value, value);
}

function questionLikeFinding(value) {
  const text = cleanString(value).normalize("NFC").toLowerCase();
  if (!text) return false;
  if (/[?？]\s*$/u.test(text)) return true;
  return /^(?:શું|શા માટે|કેમ|ક્યારે|ક્યાં|કયો|કઈ|કેટલો|કેટલી|કેટલું|what|why|how|when|where|which|is|are|do|does|should|can)\b/iu.test(text);
}

function validateInterpreterV2(raw, context) {
  const warnings = [];
  if (!isObject(raw)) {
    return { status: "rejected", interpretation: null, warnings: [warning("INVALID_ROOT", "$")] };
  }
  checkFields(raw, V2_ROOT_FIELDS, "", warnings);
  if (raw.schemaVersion !== 2) warnings.push(warning("INVALID_SCHEMA_VERSION", "schemaVersion"));

  const projection = {
    schemaVersion: 1,
    detectedLanguage: raw.detectedLanguage,
    englishMeaning: raw.englishMeaning,
    interactionType: raw.interactionType,
    questionReference: raw.questionReference,
    symptomAssertions: Array.isArray(raw.symptomAssertions)
      ? raw.symptomAssertions.map(({ evidenceText: _evidenceText, ...assertion }) => assertion)
      : raw.symptomAssertions,
    corrections: raw.corrections,
    reply: raw.reply,
    needsClarification: raw.needsClarification,
    confidence: raw.confidence,
  };
  const base = validateInterpreterV1(projection, context);
  warnings.push(...base.warnings);

  if (!isObject(raw.interactionSignals)) {
    warnings.push(warning("INVALID_INTERACTION_SIGNALS", "interactionSignals"));
  } else {
    checkFields(raw.interactionSignals, SIGNAL_FIELDS, "interactionSignals", warnings);
    for (const field of SIGNAL_FIELDS) {
      if (typeof raw.interactionSignals[field] !== "boolean") {
        warnings.push(warning("INVALID_INTERACTION_SIGNAL", `interactionSignals.${field}`));
      }
    }
    const precedence = [
      ["refusal", "refusal"], ["confusion", "confusion"], ["questionEcho", "question_echo"],
      ["patientQuestion", "patient_question"], ["correction", "correction"], ["answer", "answer"],
      ["denial", "denial"], ["newInformation", "new_information"], ["unknown", "unknown"],
    ];
    const primary = precedence.find(([signal]) => raw.interactionSignals[signal] === true)?.[1];
    if (!primary || raw.interactionType !== primary) {
      warnings.push(warning("INTERACTION_PRIMARY_MISMATCH", "interactionType"));
    }
  }

  const answersQuestion = raw.questionReference?.answersQuestion === true;
  const answerSignal = raw.interactionSignals?.answer === true;
  const hasQuestionAnswer = raw.questionAnswer !== null && raw.questionAnswer !== undefined;
  if (!Object.hasOwn(raw, "questionAnswer")) {
    warnings.push(warning("QUESTION_ANSWER_REQUIRED", "questionAnswer"));
  } else if ((answersQuestion || answerSignal) && !hasQuestionAnswer) {
    warnings.push(warning("QUESTION_ANSWER_REQUIRED", "questionAnswer"));
  } else if (hasQuestionAnswer && (!answersQuestion || !answerSignal)) {
    warnings.push(warning("QUESTION_ANSWER_FLAG_MISMATCH", "questionAnswer"));
  } else if (!hasQuestionAnswer && (answersQuestion || answerSignal)) {
    warnings.push(warning("QUESTION_ANSWER_FLAG_MISMATCH", "questionAnswer"));
  }
  if (hasQuestionAnswer) {
    if (!isObject(raw.questionAnswer)) {
      warnings.push(warning("INVALID_QUESTION_ANSWER", "questionAnswer"));
    } else {
      checkFields(raw.questionAnswer, QUESTION_ANSWER_FIELDS, "questionAnswer", warnings);
      const key = cleanString(raw.questionAnswer.questionKey);
      const currentKey = cleanString(context.currentUnresolvedQuestion?.questionKey);
      if (!key || key !== currentKey || key !== cleanString(raw.questionReference?.questionKey)) {
        warnings.push(warning("QUESTION_ANSWER_KEY_MISMATCH", "questionAnswer.questionKey"));
      }
      if (!ANSWER_TYPES.has(raw.questionAnswer.answerType) ||
          expectedAnswerType(key) !== raw.questionAnswer.answerType) {
        warnings.push(warning("QUESTION_ANSWER_TYPE_MISMATCH", "questionAnswer.answerType"));
      }
      const evidenceText = cleanString(raw.questionAnswer.evidenceText);
      if (!evidenceText || !cleanString(context.latestPatientMessage).includes(evidenceText)) {
        warnings.push(warning("QUESTION_ANSWER_EVIDENCE_NOT_IN_MESSAGE", "questionAnswer.evidenceText"));
      } else if (!answerValueValidation({
        answerType: raw.questionAnswer.answerType,
        value: raw.questionAnswer.value,
        evidenceText,
        questionKey: key,
      })) {
        warnings.push(warning("INVALID_QUESTION_ANSWER_VALUE", "questionAnswer.value"));
      }
    }
  }

  if (Array.isArray(raw.symptomAssertions)) {
    for (const [index, assertion] of raw.symptomAssertions.entries()) {
      const evidenceText = cleanString(assertion?.evidenceText);
      if (!isObject(assertion) || !Object.hasOwn(assertion, "evidenceText") ||
          !evidenceText || !cleanString(context.latestPatientMessage).includes(evidenceText)) {
        warnings.push(warning("ASSERTION_EVIDENCE_NOT_IN_MESSAGE", `symptomAssertions[${index}].evidenceText`));
      }
      if (isObject(assertion)) checkFields(assertion, new Set([...ASSERTION_FIELDS, "evidenceText"]), `symptomAssertions[${index}]`, warnings);
    }
    const correctionsById = new Map();
    for (const correction of Array.isArray(raw.corrections) ? raw.corrections : []) {
      const list = correctionsById.get(correction?.symptomId) || [];
      list.push(correction);
      correctionsById.set(correction?.symptomId, list);
    }
    for (const [symptomId, corrections] of correctionsById) {
      const assertions = raw.symptomAssertions.filter((item) => item?.symptomId === symptomId);
      if (corrections.length !== 1) warnings.push(warning("DUPLICATE_CORRECTION", "corrections"));
      if (assertions.length === 0) warnings.push(warning("CORRECTION_ASSERTION_MISSING", "symptomAssertions"));
      if (assertions.length > 1) warnings.push(warning("DUPLICATE_CORRECTION_ASSERTION", "symptomAssertions"));
      if (corrections.length === 1 && assertions.length === 1 && assertions[0].status !== corrections[0].to) {
        warnings.push(warning("CORRECTION_ASSERTION_STATUS_MISMATCH", "symptomAssertions"));
      }
    }
  }

  if (!Array.isArray(raw.unmappedFindings)) {
    warnings.push(warning("INVALID_UNMAPPED_FINDINGS", "unmappedFindings"));
  } else {
    const seen = new Set();
    raw.unmappedFindings.forEach((finding, index) => {
      const path = `unmappedFindings[${index}]`;
      if (!isObject(finding)) return warnings.push(warning("INVALID_UNMAPPED_FINDING", path));
      checkFields(finding, UNMAPPED_FIELDS, path, warnings);
      if (!["symptom", "clinical_finding", "other"].includes(finding.category)) warnings.push(warning("INVALID_UNMAPPED_CATEGORY", `${path}.category`));
      if (!["no_supported_catalog_match", "ambiguous_catalog_mapping"].includes(finding.reason)) warnings.push(warning("INVALID_UNMAPPED_REASON", `${path}.reason`));
      const originalText = cleanString(finding.originalText);
      if (!originalText || !cleanString(context.latestPatientMessage).includes(originalText)) warnings.push(warning("UNMAPPED_EVIDENCE_NOT_IN_MESSAGE", `${path}.originalText`));
      if (questionLikeFinding(originalText)) warnings.push(warning("UNMAPPED_FINDING_IS_QUESTION", `${path}.originalText`));
      if (!cleanString(finding.englishMeaning)) warnings.push(warning("INVALID_UNMAPPED_MEANING", `${path}.englishMeaning`));
      if (!Number.isFinite(finding.confidence) || finding.confidence < 0 || finding.confidence > 1) warnings.push(warning("INVALID_UNMAPPED_CONFIDENCE", `${path}.confidence`));
      const normalized = originalText.normalize("NFC").toLowerCase().replace(/\s+/g, " ");
      if (seen.has(normalized)) warnings.push(warning("DUPLICATE_UNMAPPED_FINDING", path));
      seen.add(normalized);
    });
  }

  return warnings.length
    ? { status: "rejected", interpretation: null, warnings }
    : { status: "valid", interpretation: clone(raw), warnings: [] };
}

export function validateInterpreterOutput(raw, context = {}) {
  if (raw?.schemaVersion === 2) return validateInterpreterV2(raw, context);
  return validateInterpreterV1(raw, context);
}

export function createInterpreterInput({ conversation = [], existingSymptoms = [], patientMessage = "" }) {
  const recentConversation = conversation
    .filter(isObject)
    .map((message) => ({
      role: message.role === "assistant" ? "assistant" : "patient",
      content: cleanString(message.content ?? message.text ?? message.message),
      questionKey: cleanString(message.questionKey) || null,
    }))
    .filter((message) => message.content)
    .slice(-12);
  let currentUnresolvedQuestion = null;
  for (let index = recentConversation.length - 1; index >= 0; index -= 1) {
    const message = recentConversation[index];
    if (message.role === "assistant" && message.questionKey) {
      const parts = message.questionKey.split(":");
      currentUnresolvedQuestion = {
        questionKey: message.questionKey,
        questionType: parts.at(-1) || null,
        content: message.content,
      };
      break;
    }
  }
  return {
    recentConversation,
    currentSymptoms: clone(existingSymptoms),
    latestPatientMessage: cleanString(patientMessage),
    currentUnresolvedQuestion,
    allowedSymptoms: Object.values(SYMPTOM_CATALOG).map(({ id, displayName }) => ({
      id, displayName,
    })),
  };
}

export function buildInterpreterJsonSchema(allowedSymptoms = []) {
  const symptomIds = allowedSymptoms.map(({ id }) => cleanString(id)).filter(Boolean);
  const nullableString = { anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] };
  const state = { type: "string", enum: [...ASSERTION_STATES] };
  const symptomId = { type: "string", enum: symptomIds };
  return {
    type: "object",
    additionalProperties: false,
    required: [
      "schemaVersion", "detectedLanguage", "englishMeaning", "interactionType",
      "interactionSignals", "questionReference", "questionAnswer", "symptomAssertions",
      "corrections", "unmappedFindings", "reply", "needsClarification", "confidence",
    ],
    properties: {
      schemaVersion: { type: "integer", enum: [2] },
      detectedLanguage: { type: "string", minLength: 1 },
      englishMeaning: { type: "string", minLength: 1 },
      interactionType: { type: "string", enum: [...INTERACTION_TYPES] },
      interactionSignals: {
        type: "object",
        additionalProperties: false,
        required: [...SIGNAL_FIELDS],
        properties: Object.fromEntries([...SIGNAL_FIELDS].map((field) => [field, { type: "boolean" }])),
      },
      questionReference: {
        type: "object",
        additionalProperties: false,
        required: ["questionKey", "isEcho", "answersQuestion"],
        properties: {
          questionKey: nullableString,
          isEcho: { type: "boolean" },
          answersQuestion: { type: "boolean" },
        },
      },
      questionAnswer: {
        anyOf: [
          { type: "null" },
          {
            type: "object",
            additionalProperties: false,
            required: ["questionKey", "answerType", "value", "evidenceText"],
            properties: {
              questionKey: { type: "string", minLength: 1 },
              answerType: { type: "string", enum: [...ANSWER_TYPES] },
              value: { anyOf: [{ type: "string", minLength: 1 }, { type: "boolean" }, { type: "integer", minimum: 0 }] },
              evidenceText: { type: "string", minLength: 1 },
            },
          },
        ],
      },
      symptomAssertions: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["symptomId", "status", "duration", "severity", "attributes", "evidenceText"],
          properties: {
            symptomId,
            status: state,
            duration: nullableString,
            severity: { anyOf: [{ type: "string", enum: [...SEVERITIES] }, { type: "null" }] },
            attributes: {
              type: "object",
              additionalProperties: false,
              required: ["chills"],
              properties: { chills: { anyOf: [{ type: "boolean" }, { type: "null" }] } },
            },
            evidenceText: { type: "string", minLength: 1 },
          },
        },
      },
      corrections: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["symptomId", "from", "to", "evidenceText"],
          properties: {
            symptomId,
            from: state,
            to: state,
            evidenceText: { type: "string", minLength: 1 },
          },
        },
      },
      unmappedFindings: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["category", "originalText", "englishMeaning", "reason", "confidence"],
          properties: {
            category: { type: "string", enum: ["symptom", "clinical_finding", "other"] },
            originalText: { type: "string", minLength: 1 },
            englishMeaning: { type: "string", minLength: 1 },
            reason: { type: "string", enum: ["no_supported_catalog_match", "ambiguous_catalog_mapping"] },
            confidence: { type: "number", minimum: 0, maximum: 1 },
          },
        },
      },
      reply: {
        type: "object",
        additionalProperties: false,
        required: ["gujarati", "english"],
        properties: {
          gujarati: { type: "string", minLength: 1 },
          english: { type: "string", minLength: 1 },
        },
      },
      needsClarification: { type: "boolean" },
      confidence: { type: "number", minimum: 0, maximum: 1 },
    },
  };
}

export function getInterpreterExamples() {
  const base = {
    schemaVersion: 2,
    detectedLanguage: "Gujarati",
    corrections: [],
    questionAnswer: null,
    unmappedFindings: [],
    needsClarification: false,
    confidence: 0.95,
  };
  return [
    {
      name: "current answer",
      context: {
        recentConversation: [{ role: "assistant", content: "ચક્કર આવવાની તકલીફ ક્યારથી શરૂ થઈ?", questionKey: "symptom:dizziness:duration" }],
        currentSymptoms: [{ id: "dizziness", present: true, duration: null, severity: null }],
        currentUnresolvedQuestion: { questionKey: "symptom:dizziness:duration", content: "ચક્કર આવવાની તકલીફ ક્યારથી શરૂ થઈ?" },
        latestPatientMessage: "ત્રણ દિવસથી ચક્કર આવે છે",
      },
      output: {
        ...base,
        englishMeaning: "I have felt dizzy for three days.",
        interactionType: "answer",
        interactionSignals: { answer: true, newInformation: false, correction: false, denial: false, patientQuestion: false, confusion: false, questionEcho: false, refusal: false, unknown: false },
        questionReference: { questionKey: "symptom:dizziness:duration", isEcho: false, answersQuestion: true },
        questionAnswer: { questionKey: "symptom:dizziness:duration", answerType: "duration", value: "3 days", evidenceText: "ત્રણ દિવસથી" },
        symptomAssertions: [{ symptomId: "dizziness", status: "present", duration: "3 days", severity: null, attributes: { chills: null }, evidenceText: "ત્રણ દિવસથી ચક્કર આવે છે" }],
        reply: { gujarati: "સમજાયું, તમને ત્રણ દિવસથી ચક્કર આવે છે.", english: "Understood, you have felt dizzy for three days." },
      },
    },
    {
      name: "correction plus answer",
      context: {
        recentConversation: [{ role: "assistant", content: "માથાનો દુખાવો અત્યારે કેટલો તીવ્ર છે?", questionKey: "symptom:headache:severity" }],
        currentSymptoms: [{ id: "headache", present: false, duration: null, severity: null }],
        currentUnresolvedQuestion: { questionKey: "symptom:headache:severity", content: "માથાનો દુખાવો અત્યારે કેટલો તીવ્ર છે?" },
        latestPatientMessage: "માથાનો દુખાવો પાછો આવ્યો છે અને severe છે",
      },
      output: {
        ...base,
        englishMeaning: "The headache has returned and is very severe.",
        interactionType: "correction",
        interactionSignals: { answer: true, newInformation: false, correction: true, denial: false, patientQuestion: false, confusion: false, questionEcho: false, refusal: false, unknown: false },
        questionReference: { questionKey: "symptom:headache:severity", isEcho: false, answersQuestion: true },
        questionAnswer: { questionKey: "symptom:headache:severity", answerType: "severity", value: "severe", evidenceText: "severe" },
        symptomAssertions: [{ symptomId: "headache", status: "present", duration: null, severity: "severe", attributes: { chills: null }, evidenceText: "માથાનો દુખાવો પાછો આવ્યો છે" }],
        corrections: [{ symptomId: "headache", from: "denied", to: "present", evidenceText: "માથાનો દુખાવો પાછો આવ્યો છે" }],
        reply: { gujarati: "સમજાયું, માથાનો દુખાવો પાછો આવ્યો છે અને વધારે છે.", english: "Understood, the headache has returned and is severe." },
      },
    },
    {
      name: "presence correction without requested duration",
      context: {
        recentConversation: [{ role: "assistant", content: "ઉધરસ ફરી શરૂ થયા પછી કેટલો સમય થયો?", questionKey: "symptom:cough:duration" }],
        currentSymptoms: [{ id: "cough", present: false, duration: null, severity: null }],
        currentUnresolvedQuestion: { questionKey: "symptom:cough:duration", content: "ઉધરસ ફરી શરૂ થયા પછી કેટલો સમય થયો?" },
        latestPatientMessage: "ખાંસી હવે પાછી ઊપડી છે",
      },
      output: {
        ...base,
        englishMeaning: "The cough has returned.",
        interactionType: "correction",
        interactionSignals: { answer: false, newInformation: false, correction: true, denial: false, patientQuestion: false, confusion: false, questionEcho: false, refusal: false, unknown: false },
        questionReference: { questionKey: "symptom:cough:duration", isEcho: false, answersQuestion: false },
        symptomAssertions: [{ symptomId: "cough", status: "present", duration: null, severity: null, attributes: { chills: null }, evidenceText: "ખાંસી હવે પાછી ઊપડી છે" }],
        corrections: [{ symptomId: "cough", from: "denied", to: "present", evidenceText: "ખાંસી હવે પાછી ઊપડી છે" }],
        reply: { gujarati: "સમજાયું, ખાંસી ફરી શરૂ થઈ છે; કેટલો સમય થયો તે જણાવશો?", english: "Understood, the cough has returned; please say how long ago it restarted." },
      },
    },
    {
      name: "old question echo",
      context: {
        recentConversation: [
          { role: "assistant", content: "પેટનો દુખાવો કેટલો તીવ્ર લાગે છે?", questionKey: "symptom:abdominalPain:severity" },
          { role: "assistant", content: "ઉધરસની શરૂઆત ક્યારે થઈ?", questionKey: "symptom:cough:duration" },
        ],
        currentUnresolvedQuestion: { questionKey: "symptom:cough:duration", content: "ઉધરસની શરૂઆત ક્યારે થઈ?" },
        latestPatientMessage: "પેટનો દુખાવો કેટલો તીવ્ર લાગે છે?",
      },
      output: {
        ...base,
        englishMeaning: "How severe does the abdominal pain feel?",
        interactionType: "question_echo",
        interactionSignals: { answer: false, newInformation: false, correction: false, denial: false, patientQuestion: false, confusion: false, questionEcho: true, refusal: false, unknown: false },
        questionReference: { questionKey: "symptom:abdominalPain:severity", isEcho: true, answersQuestion: false },
        symptomAssertions: [],
        reply: { gujarati: "કૃપા કરીને જણાવો કે ઉધરસ ક્યારથી શરૂ થઈ.", english: "Please say when the cough began." },
        needsClarification: true,
      },
    },
    {
      name: "multi-symptom clause negation",
      context: { recentConversation: [], currentSymptoms: [], currentUnresolvedQuestion: null, latestPatientMessage: "મને ચક્કર આવે છે, પરંતુ ઉલટી થતી નથી" },
      output: {
        ...base,
        englishMeaning: "I feel dizzy, but I am not vomiting.",
        interactionType: "new_information",
        interactionSignals: { answer: false, newInformation: true, correction: false, denial: false, patientQuestion: false, confusion: false, questionEcho: false, refusal: false, unknown: false },
        questionReference: { questionKey: null, isEcho: false, answersQuestion: false },
        symptomAssertions: [
          { symptomId: "dizziness", status: "present", duration: null, severity: null, attributes: { chills: null }, evidenceText: "ચક્કર આવે છે" },
          { symptomId: "vomiting", status: "denied", duration: null, severity: null, attributes: { chills: null }, evidenceText: "ઉલટી થતી નથી" },
        ],
        reply: { gujarati: "સમજાયું, તમને ચક્કર આવે છે પરંતુ ઉલટી થતી નથી.", english: "Understood, you feel dizzy but are not vomiting." },
      },
    },
  ];
}

export function buildInterpreterPrompt(input) {
  const schema = buildInterpreterJsonSchema(input.allowedSymptoms);
  return [
    "You are a conversational interpreter for Gujarati rural-health conversations.",
    "Interpret only the latest patient turn. Never diagnose, triage, recommend treatment, or change clinical state.",
    "Use only symptom IDs in allowedSymptoms. For unsupported complaints return no catalog assertion; never invent an ID.",
    "Return exactly one JSON object matching the complete schema. Every listed field is required. Use null for unknown nullable values, [] for no assertions or corrections, and {} only where the schema permits it. Never add fields.",
    "questionReference.questionKey must be null or copied exactly from an assistant question in context. answersQuestion=true must refer to currentUnresolvedQuestion.",
    "Set answersQuestion=true only when the latest patient message supplies a usable clinical value for the current unresolved question. Refusal, confusion, question echo, patient question, and uncertainty without a usable value must use answersQuestion=false.",
    "A symptom-presence correction is not an answer to a duration, severity, frequency, or attribute question unless the same latest message separately supplies that requested usable value.",
    "questionAnswer is required and nullable. A non-null questionAnswer requires answersQuestion=true and interactionSignals.answer=true; either true flag requires a non-null questionAnswer. Copy the exact current questionKey and exact latest-message evidence. Frequency values must be numeric while evidence preserves the patient's phrasing.",
    "Question targets must use actual allowed catalog follow-up fields. Preserve only unsupported clinical complaints or findings in unmappedFindings instead of forcing them to a nearby symptom ID. Never put a patient question, refusal, confusion, echo, or other conversational text in unmappedFindings. Every symptom assertion requires its own exact latest-message evidenceText.",
    "For corrections, copy the prior state exactly from currentSymptoms: present=true means present, present=false means denied, and missing or unclear means unknown or uncertain. Put the new state in corrections.to. A correction may simultaneously answer the current question when it supplies a usable duration, severity, or requested attribute.",
    `COMPLETE JSON SCHEMA\n${JSON.stringify(schema)}`,
    `CONTEXTUAL EXAMPLES\n${JSON.stringify(getInterpreterExamples())}`,
    `INPUT\n${JSON.stringify(input)}`,
    "FINAL PRIMARY-INTENT CHECK: interactionType must equal the highest-precedence true interactionSignals field in this exact order: refusal > confusion > questionEcho > patientQuestion > correction > answer > denial > newInformation > unknown. A correction plus an answer remains correction. A patient question plus new symptom information remains patient_question.",
  ].join("\n\n");
}

export function getGroqResponseFormat({ model, schema }) {
  if (STRICT_GROQ_MODELS.has(cleanString(model))) {
    return {
      type: "json_schema",
      json_schema: { name: "conversational_interpretation", strict: true, schema },
    };
  }
  return { type: "json_object" };
}

function readHeader(headers, name) {
  if (typeof headers?.get === "function") return headers.get(name);
  return headers?.[name] ?? headers?.[name.toLowerCase()] ?? null;
}

export function classifyProviderError(error) {
  const status = Number(error?.status ?? error?.response?.status);
  const retryAfterSeconds = Number(readHeader(error?.headers ?? error?.response?.headers, "retry-after"));
  const retryAfterMs = Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0
    ? Math.round(retryAfterSeconds * 1000) : null;
  let code = "provider_error";
  if (error?.name === "AbortError" || /timeout/i.test(cleanString(error?.name))) code = "timeout";
  else if (status === 400 || status === 422) code = "invalid_request";
  else if (status === 401) code = "authentication_failed";
  else if (status === 403) code = "permission_denied";
  else if (status === 404) code = "model_not_found";
  else if (status === 413) code = "request_too_large";
  else if (status === 429) code = "rate_limited";
  else if ([498, 502, 503].includes(status)) code = "provider_capacity";
  else if (status === 499) code = "cancelled";
  return {
    code,
    httpStatus: Number.isFinite(status) ? status : null,
    retryAfterMs,
  };
}

function assertionMap(items = []) {
  return new Map(items.map((item) => [item.symptomId ?? item.id, item.status ?? currentState(item)]));
}

export function compareShadowWithProduction({ interpretation, productionResult }) {
  const shadow = assertionMap(interpretation?.symptomAssertions);
  const production = assertionMap(productionResult?.symptoms);
  const ids = new Set([...shadow.keys(), ...production.keys()]);
  return {
    language: cleanString(interpretation?.detectedLanguage).toLowerCase() ===
      cleanString(productionResult?.detectedLanguage).toLowerCase(),
    symptomIds: [...shadow.keys()].sort().join("|") === [...production.keys()].sort().join("|"),
    symptomStates: [...ids].every((id) => shadow.get(id) === production.get(id)),
    answeredQuestion: Boolean(interpretation?.questionReference?.answersQuestion) ===
      Boolean(productionResult?.answeredInformation?.length),
  };
}

function safeEvent({ requestId, status, durationMs, provider, model, validation, interpretation, agreement, error }) {
  return {
    event: "conversational_interpreter_shadow",
    schemaVersion: 1,
    requestId: requestId || null,
    status,
    provider: provider || null,
    model: model || null,
    durationMs: Math.round(durationMs),
    interactionType: interpretation?.interactionType || null,
    needsClarification: interpretation?.needsClarification ?? null,
    warningCodes: validation?.warnings?.map(({ code }) => code) || [],
    warningPaths: validation?.warnings?.map(({ path }) => path) || [],
    agreement: agreement || null,
    errorCode: error || null,
  };
}

export function emitShadowEvent(event, sink = console.info) {
  sink(JSON.stringify(event));
}

export async function callShadowProvider(prompt, { timeoutMs, provider = "groq", responseSchema = null } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    if (provider === "ollama") {
      const response = await fetch(`${OLLAMA_CONFIG.url}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: OLLAMA_CONFIG.model, prompt, stream: false, format: "json",
          options: { temperature: 0, seed: 42 },
        }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Ollama status ${response.status}`);
      const raw = await response.json();
      return { text: raw.response, provider: "ollama", model: OLLAMA_CONFIG.model };
    }
    const apiKey = cleanString(process.env.CONVERSATIONAL_INTERPRETER_GROQ_API_KEY);
    if (!apiKey) {
      const error = new Error("Separate shadow Groq credential is not configured.");
      error.code = "SHADOW_CREDENTIAL_MISSING";
      throw error;
    }
    const model = cleanString(process.env.CONVERSATIONAL_INTERPRETER_GROQ_MODEL) ||
      cleanString(process.env.GROQ_MODEL) || "llama-3.3-70b-versatile";
    const client = new Groq({ apiKey, timeout: timeoutMs, maxRetries: 0 });
    const schema = responseSchema || buildInterpreterJsonSchema(
      Object.values(SYMPTOM_CATALOG).map(({ id, displayName }) => ({ id, displayName }))
    );
    const completion = await client.chat.completions.create({
      model,
      messages: [
        { role: "system", content: "Return only one valid JSON object." },
        { role: "user", content: prompt },
      ],
      temperature: 0,
      max_completion_tokens: 900,
      response_format: getGroqResponseFormat({ model, schema }),
    }, { signal: controller.signal });
    return { text: completion?.choices?.[0]?.message?.content, provider: "groq", model: completion?.model || model };
  } finally {
    clearTimeout(timer);
  }
}

export async function runValidatedConversationInterpreter({
  input,
  timeoutMs,
  provider = "groq",
  providerCall = callShadowProvider,
}) {
  const interpreterInput = createInterpreterInput(input);
  const prompt = buildInterpreterPrompt(clone(interpreterInput));
  const responseSchema = buildInterpreterJsonSchema(interpreterInput.allowedSymptoms);
  const providerResult = await providerCall(prompt, {
    timeoutMs,
    provider,
    responseSchema,
  });
  let raw;
  try {
    raw = JSON.parse(cleanString(providerResult.text));
  } catch {
    const error = new Error("The conversational interpreter returned invalid JSON.");
    error.code = "INTERPRETER_INVALID_JSON";
    throw error;
  }
  const validation = validateInterpreterOutput(raw, {
    allowedSymptomIds: interpreterInput.allowedSymptoms.map(({ id }) => id),
    currentSymptoms: interpreterInput.currentSymptoms,
    latestPatientMessage: interpreterInput.latestPatientMessage,
    recentConversation: interpreterInput.recentConversation,
    currentUnresolvedQuestion: interpreterInput.currentUnresolvedQuestion,
  });
  if (validation.status !== "valid" || validation.interpretation?.schemaVersion !== 2) {
    const error = new Error("The conversational interpreter response failed validation.");
    error.code = "INTERPRETER_VALIDATION_FAILED";
    error.warningCodes = validation.warnings.map(({ code }) => code);
    throw error;
  }
  return {
    interpretation: validation.interpretation,
    provider: providerResult.provider,
    model: providerResult.model,
  };
}

let shadowBusy = false;

export async function runConversationInterpreterShadow({
  input,
  productionResult,
  requestId,
  config = CONVERSATIONAL_INTERPRETER_CONFIG,
  random = Math.random,
  providerCall = callShadowProvider,
  eventSink = console.info,
  provider = "groq",
}) {
  const startedAt = performance.now();
  const finish = (details) => {
    const event = safeEvent({ requestId, durationMs: performance.now() - startedAt, ...details });
    emitShadowEvent(event, eventSink);
    return event;
  };
  if (!config.enabled) return { status: "disabled" };
  if (random() >= config.sampleRate) return { status: "not_sampled" };
  if (shadowBusy) return finish({ status: "skipped_busy" });
  shadowBusy = true;
  try {
    const interpreterInput = createInterpreterInput(input);
    const prompt = buildInterpreterPrompt(clone(interpreterInput));
    const responseSchema = buildInterpreterJsonSchema(interpreterInput.allowedSymptoms);
    const providerResult = await providerCall(prompt, { timeoutMs: config.timeoutMs, provider, responseSchema });
    let raw;
    try {
      raw = JSON.parse(cleanString(providerResult.text));
    } catch {
      return finish({ status: "rejected", provider: providerResult.provider, model: providerResult.model,
        validation: { warnings: [warning("INVALID_JSON", "$")] } });
    }
    const validation = validateInterpreterOutput(raw, {
      allowedSymptomIds: interpreterInput.allowedSymptoms.map(({ id }) => id),
      currentSymptoms: interpreterInput.currentSymptoms,
      latestPatientMessage: interpreterInput.latestPatientMessage,
      recentConversation: interpreterInput.recentConversation,
      currentUnresolvedQuestion: interpreterInput.currentUnresolvedQuestion,
    });
    if (validation.status !== "valid") {
      return finish({ status: "rejected", provider: providerResult.provider, model: providerResult.model, validation });
    }
    const agreement = compareShadowWithProduction({ interpretation: validation.interpretation, productionResult: clone(productionResult) });
    return finish({ status: "compared", provider: providerResult.provider, model: providerResult.model,
      validation, interpretation: validation.interpretation, agreement });
  } catch (error) {
    const code = error?.name === "AbortError" ? "SHADOW_TIMEOUT" : error?.code || "SHADOW_PROVIDER_FAILED";
    return finish({ status: code === "SHADOW_TIMEOUT" ? "timed_out" : "provider_failed", error: code });
  } finally {
    shadowBusy = false;
  }
}
