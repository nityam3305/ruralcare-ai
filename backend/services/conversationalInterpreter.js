import Groq from "groq-sdk";

import {
  CONVERSATIONAL_INTERPRETER_CONFIG,
  CONVERSATIONAL_INTERPRETER_OFFLINE_CONFIG,
  isLoopbackOllamaUrl,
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
const V3_ACTIONS = new Set([
  "acknowledge_and_continue", "clarify_answer", "answer_patient_question",
  "confirm_correction", "ask_relevant_followup", "complete_for_nurse_review",
]);
const V3_ACKNOWLEDGEMENTS = new Set([
  "answer_received", "information_noted", "correction_noted",
  "clarification_needed", "patient_question_noted", "neutral",
]);
const V3_ROOT_FIELDS = new Set([
  "schemaVersion", "detectedLanguage", "englishMeaning", "suggestedDialogueAction",
  "suggestedQuestionKey", "interactionSignals", "questionReference", "questionAnswer",
  "patientQuestion", "symptomAssertions", "corrections", "unmappedFindings",
  "acknowledgementIntent", "needsClarification", "confidence",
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

function answerValueValidation({ answerType, value, evidenceText, questionKey, allowQualitativeFrequency = false }) {
  if (answerType === "additional_symptoms") {
    if (questionKey !== "general:additionalSymptoms" || typeof value !== "boolean") return false;
    return validateFieldAnswer({ field: "blood", patientText: evidenceText }).value === value;
  }
  const target = followUpTarget(questionKey);
  if (!target || expectedAnswerType(questionKey) !== answerType) return false;
  if (answerType === "frequency" &&
      ((!Number.isInteger(value) || value < 0) &&
       !(allowQualitativeFrequency && ["few", "many"].includes(value)))) return false;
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
  if (raw?.schemaVersion === 3) return validateInterpreterV3(raw, context);
  if (raw?.schemaVersion === 2) return validateInterpreterV2(raw, context);
  return validateInterpreterV1(raw, context);
}

function exactEvidence(value, latestMessage) {
  const evidence = cleanString(value);
  return evidence && cleanString(latestMessage).includes(evidence) ? evidence : null;
}

function validateInterpreterV3(raw, context = {}) {
  const warnings = [];
  const requiredContainers = [
    "interactionSignals", "questionReference", "questionAnswer", "patientQuestion",
    "symptomAssertions", "corrections", "unmappedFindings", "acknowledgementIntent",
  ];
  if (!isObject(raw) || raw.schemaVersion !== 3) {
    return { status: "rejected", structural: true, interpretation: null,
      warnings: [warning("INVALID_ROOT_SCHEMA", "$")] };
  }
  for (const field of Object.keys(raw)) {
    if (FORBIDDEN_FIELDS.has(field) || !V3_ROOT_FIELDS.has(field)) {
      warnings.push(warning(FORBIDDEN_FIELDS.has(field) ? "FORBIDDEN_FIELD" : "UNKNOWN_ROOT_FIELD", field));
    }
  }
  const missing = requiredContainers.filter((field) => !Object.hasOwn(raw, field));
  if (missing.length || !Array.isArray(raw.symptomAssertions) || !Array.isArray(raw.corrections) ||
      !Array.isArray(raw.unmappedFindings) || !isObject(raw.interactionSignals) ||
      !isObject(raw.questionReference) ||
      !(raw.questionAnswer === null || isObject(raw.questionAnswer)) ||
      !(raw.patientQuestion === null || isObject(raw.patientQuestion)) ||
      !isObject(raw.acknowledgementIntent) || warnings.length) {
    return { status: "rejected", structural: true, interpretation: null,
      warnings: [...warnings, ...missing.map((field) => warning("MISSING_REQUIRED_CONTAINER", field))] };
  }

  const allowedIds = new Set(context.allowedSymptomIds || Object.keys(SYMPTOM_CATALOG));
  const latest = cleanString(context.latestPatientMessage);
  const acceptedAssertions = [];
  raw.symptomAssertions.forEach((item, index) => {
    const path = `symptomAssertions[${index}]`;
    if (!isObject(item) || !allowedIds.has(item.symptomId)) {
      warnings.push(warning("UNKNOWN_OR_INVALID_SYMPTOM_ASSERTION", path));
      return;
    }
    const evidenceText = exactEvidence(item.evidenceText, latest);
    if (!evidenceText || !["present", "denied"].includes(item.status)) {
      warnings.push(warning("UNGROUNDED_OR_NONCLINICAL_ASSERTION", path));
      return;
    }
    let duration = item.duration ?? null;
    const groundedDuration = duration === null ? null :
      validateFieldAnswer({ field: "duration", patientText: evidenceText });
    if (duration !== null && (!groundedDuration.valid || !Object.is(groundedDuration.value, duration))) {
      warnings.push(warning("INVALID_OPTIONAL_DURATION", `${path}.duration`));
      duration = null;
    }
    let severity = item.severity ?? null;
    const groundedSeverity = severity === null ? null :
      validateFieldAnswer({ field: "severity", patientText: evidenceText });
    if (severity !== null && (!SEVERITIES.has(severity) || !groundedSeverity.valid ||
        !Object.is(groundedSeverity.value, severity))) {
      warnings.push(warning("INVALID_OPTIONAL_SEVERITY", `${path}.severity`));
      severity = null;
    }
    const attributes = {};
    if (isObject(item.attributes)) {
      const allowedFields = new Set((SYMPTOM_CATALOG[item.symptomId]?.followUps || [])
        .map(({ field }) => field).filter((field) => !["duration", "severity"].includes(field)));
      for (const [field, value] of Object.entries(item.attributes)) {
        if (!allowedFields.has(field)) {
          warnings.push(warning("INVALID_OPTIONAL_ATTRIBUTE", `${path}.attributes.${field}`));
          continue;
        }
        const validated = validateFieldAnswer({ field, patientText: evidenceText, modelValue: value });
        if (validated.valid && Object.is(validated.value, value)) attributes[field] = value;
        else warnings.push(warning("INVALID_OPTIONAL_ATTRIBUTE", `${path}.attributes.${field}`));
      }
    }
    acceptedAssertions.push({
      symptomId: item.symptomId, status: item.status, duration, severity,
      attributes, evidenceText,
    });
  });

  const currentById = new Map((context.currentSymptoms || []).map((item) => [item.id, item]));
  const acceptedCorrections = [];
  const correctionIds = new Set();
  raw.corrections.forEach((item, index) => {
    const path = `corrections[${index}]`;
    const matching = acceptedAssertions.filter(({ symptomId }) => symptomId === item?.symptomId);
    const from = currentState(currentById.get(item?.symptomId));
    const evidenceText = exactEvidence(item?.evidenceText, latest);
    if (!isObject(item) || correctionIds.has(item.symptomId) || matching.length !== 1 ||
        !evidenceText || item.from !== from || item.to !== matching[0].status || item.from === item.to) {
      warnings.push(warning("INVALID_CORRECTION_ASSERTION_PAIR", path));
      if (item?.symptomId) {
        for (let i = acceptedAssertions.length - 1; i >= 0; i -= 1) {
          if (acceptedAssertions[i].symptomId === item.symptomId) acceptedAssertions.splice(i, 1);
        }
      }
      return;
    }
    correctionIds.add(item.symptomId);
    acceptedCorrections.push({ symptomId: item.symptomId, from: item.from, to: item.to, evidenceText });
  });
  for (let i = acceptedAssertions.length - 1; i >= 0; i -= 1) {
    const assertion = acceptedAssertions[i];
    const current = currentState(currentById.get(assertion.symptomId));
    if (["present", "denied"].includes(current) && current !== assertion.status && !correctionIds.has(assertion.symptomId)) {
      warnings.push(warning("CORRECTION_PAIR_MISSING", `symptomAssertions[${i}]`));
      acceptedAssertions.splice(i, 1);
    }
  }

  let questionAnswer = null;
  if (raw.questionAnswer) {
    const answer = raw.questionAnswer;
    const key = cleanString(answer.questionKey);
    const evidenceText = exactEvidence(answer.evidenceText, latest);
    const currentKey = cleanString(context.currentUnresolvedQuestion?.questionKey);
    if (key === currentKey && evidenceText && ANSWER_TYPES.has(answer.answerType) &&
        answerValueValidation({ ...answer, evidenceText, questionKey: key, allowQualitativeFrequency: true })) {
      questionAnswer = { questionKey: key, answerType: answer.answerType, value: answer.value, evidenceText };
      const target = followUpTarget(key);
      if (target) {
        const assertionIndex = acceptedAssertions.findIndex(({ symptomId }) => symptomId === target.symptomId);
        if (assertionIndex >= 0) {
          const assertion = acceptedAssertions[assertionIndex];
          const asserted = target.field === "duration" ? assertion.duration :
            target.field === "severity" ? assertion.severity : assertion.attributes[target.field];
          if (asserted !== null && asserted !== undefined && !Object.is(asserted, answer.value)) {
            warnings.push(warning("ANSWER_ASSERTION_CONFLICT", "questionAnswer"));
            questionAnswer = null;
            acceptedAssertions.splice(assertionIndex, 1);
            const correctionIndex = acceptedCorrections.findIndex(({ symptomId }) => symptomId === target.symptomId);
            if (correctionIndex >= 0) acceptedCorrections.splice(correctionIndex, 1);
          }
        }
      }
    } else warnings.push(warning("INVALID_QUESTION_ANSWER", "questionAnswer"));
  }

  let patientQuestion = null;
  if (raw.patientQuestion) {
    const evidenceText = exactEvidence(raw.patientQuestion.evidenceText, latest);
    if (evidenceText && ["process", "clinical", "other"].includes(raw.patientQuestion.category)) {
      patientQuestion = { category: raw.patientQuestion.category, evidenceText };
    } else warnings.push(warning("INVALID_PATIENT_QUESTION", "patientQuestion"));
  }
  const unmappedFindings = raw.unmappedFindings.filter((finding, index) => {
    const valid = isObject(finding) && exactEvidence(finding.originalText, latest) &&
      !questionLikeFinding(finding.originalText) && cleanString(finding.englishMeaning);
    if (!valid) warnings.push(warning("INVALID_UNMAPPED_FINDING", `unmappedFindings[${index}]`));
    return Boolean(valid);
  }).map((finding) => clone(finding));
  const candidateKeys = new Set((context.candidateQuestions || []).map(({ questionKey }) => questionKey));
  const suggestedQuestionKey = raw.suggestedQuestionKey === null || candidateKeys.has(raw.suggestedQuestionKey)
    ? raw.suggestedQuestionKey : null;
  if (raw.suggestedQuestionKey !== null && suggestedQuestionKey === null) {
    warnings.push(warning("INVALID_SUGGESTED_QUESTION", "suggestedQuestionKey"));
  }
  let acknowledgementIntent = null;
  const intentEvidence = raw.acknowledgementIntent.evidenceText === null ? null :
    exactEvidence(raw.acknowledgementIntent.evidenceText, latest);
  const acceptedEvidence = new Set([
    ...acceptedAssertions.map(({ evidenceText }) => evidenceText),
    ...acceptedCorrections.map(({ evidenceText }) => evidenceText),
    questionAnswer?.evidenceText, patientQuestion?.evidenceText,
  ].filter(Boolean));
  if (V3_ACKNOWLEDGEMENTS.has(raw.acknowledgementIntent.type) &&
      (intentEvidence === null || acceptedEvidence.has(intentEvidence))) {
    acknowledgementIntent = { type: raw.acknowledgementIntent.type, evidenceText: intentEvidence };
  } else warnings.push(warning("INVALID_ACKNOWLEDGEMENT_INTENT", "acknowledgementIntent"));

  return {
    status: warnings.length ? "partial" : "valid", structural: false, warnings,
    interpretation: {
      schemaVersion: 3, detectedLanguage: cleanString(raw.detectedLanguage) || "Unknown",
      englishMeaning: cleanString(raw.englishMeaning), suggestedDialogueAction:
        V3_ACTIONS.has(raw.suggestedDialogueAction) ? raw.suggestedDialogueAction : null,
      suggestedQuestionKey, interactionSignals: clone(raw.interactionSignals),
      questionReference: clone(raw.questionReference), questionAnswer, patientQuestion,
      symptomAssertions: acceptedAssertions, corrections: acceptedCorrections,
      unmappedFindings, acknowledgementIntent,
      needsClarification: raw.needsClarification === true,
      confidence: Number.isFinite(raw.confidence) ? raw.confidence : 0,
    },
  };
}

export function createInterpreterInput({
  conversation = [], existingSymptoms = [], patientMessage = "",
  translatedPatientMessage = null,
  translationTrusted = false,
  deterministicAnswer = null, candidateQuestions = [],
}) {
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
    translatedPatientMessage: cleanString(translatedPatientMessage) || null,
    translationTrusted: translationTrusted === true,
    currentUnresolvedQuestion,
    deterministicAnswer: clone(deterministicAnswer),
    candidateQuestions: clone(candidateQuestions),
    allowedSymptoms: Object.values(SYMPTOM_CATALOG).map(({ id, displayName }) => ({
      id, displayName,
    })),
  };
}

export function buildInterpreterV3JsonSchema(allowedSymptoms = []) {
  const v2 = buildInterpreterJsonSchema(allowedSymptoms);
  const nullableString = { anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] };
  return {
    type: "object", additionalProperties: false,
    required: [
      "schemaVersion", "detectedLanguage", "englishMeaning", "suggestedDialogueAction",
      "suggestedQuestionKey", "interactionSignals", "questionReference", "questionAnswer",
      "patientQuestion", "symptomAssertions", "corrections", "unmappedFindings",
      "acknowledgementIntent", "needsClarification", "confidence",
    ],
    properties: {
      schemaVersion: { type: "integer", enum: [3] },
      detectedLanguage: v2.properties.detectedLanguage,
      englishMeaning: v2.properties.englishMeaning,
      suggestedDialogueAction: { type: "string", enum: [...V3_ACTIONS] },
      suggestedQuestionKey: nullableString,
      interactionSignals: v2.properties.interactionSignals,
      questionReference: v2.properties.questionReference,
      questionAnswer: v2.properties.questionAnswer,
      patientQuestion: { anyOf: [{ type: "null" }, {
        type: "object", additionalProperties: false,
        required: ["category", "evidenceText"],
        properties: {
          category: { type: "string", enum: ["process", "clinical", "other"] },
          evidenceText: { type: "string", minLength: 1 },
        },
      }] },
      symptomAssertions: {
        ...v2.properties.symptomAssertions,
        items: {
          ...v2.properties.symptomAssertions.items,
          properties: {
            ...v2.properties.symptomAssertions.items.properties,
            attributes: { type: "object" },
          },
        },
      },
      corrections: v2.properties.corrections,
      unmappedFindings: v2.properties.unmappedFindings,
      acknowledgementIntent: {
        type: "object", additionalProperties: false,
        required: ["type", "evidenceText"],
        properties: { type: { type: "string", enum: [...V3_ACKNOWLEDGEMENTS] }, evidenceText: nullableString },
      },
      needsClarification: v2.properties.needsClarification,
      confidence: v2.properties.confidence,
    },
  };
}

export function getInterpreterV3Examples() {
  const signals = (enabled = {}) => ({ answer: false, newInformation: false, correction: false,
    denial: false, patientQuestion: false, confusion: false, questionEcho: false,
    refusal: false, unknown: false, ...enabled });
  const base = (overrides) => ({ schemaVersion: 3, detectedLanguage: "Gujarati",
    englishMeaning: "Patient statement.", suggestedDialogueAction: "acknowledge_and_continue",
    suggestedQuestionKey: null, interactionSignals: signals(),
    questionReference: { questionKey: null, isEcho: false, answersQuestion: false },
    questionAnswer: null, patientQuestion: null, symptomAssertions: [], corrections: [],
    unmappedFindings: [], acknowledgementIntent: { type: "neutral", evidenceText: null },
    needsClarification: false, confidence: 0.9, ...overrides });
  return [
    { name: "v3 frequency", context: { currentUnresolvedQuestion: {
      questionKey: "symptom:diarrhea:frequency", content: "પાતળા ઝાડા કેટલી વખત થયા?" },
      currentSymptoms: [{ id: "diarrhea", present: true }], latestPatientMessage: "ચાર વખત" },
      output: base({ englishMeaning: "Four times.", interactionSignals: signals({ answer: true }),
        questionReference: { questionKey: "symptom:diarrhea:frequency", isEcho: false, answersQuestion: true },
        questionAnswer: { questionKey: "symptom:diarrhea:frequency", answerType: "frequency", value: 4, evidenceText: "ચાર વખત" },
        acknowledgementIntent: { type: "answer_received", evidenceText: "ચાર વખત" } }) },
    { name: "v3 correction answer", context: { currentUnresolvedQuestion: {
      questionKey: "symptom:weakness:severity", content: "નબળાઈ કેટલી લાગે છે?" },
      currentSymptoms: [{ id: "weakness", present: false }], latestPatientMessage: "નબળાઈ ફરી થઈ છે, આ વખતે ગંભીર છે" },
      output: base({ englishMeaning: "The weakness returned and is severe.",
        suggestedDialogueAction: "confirm_correction", interactionSignals: signals({ answer: true, correction: true }),
        questionReference: { questionKey: "symptom:weakness:severity", isEcho: false, answersQuestion: true },
        questionAnswer: { questionKey: "symptom:weakness:severity", answerType: "severity", value: "severe", evidenceText: "ગંભીર" },
        symptomAssertions: [{ symptomId: "weakness", status: "present", duration: null, severity: "severe", attributes: {}, evidenceText: "નબળાઈ ફરી થઈ છે, આ વખતે ગંભીર છે" }],
        corrections: [{ symptomId: "weakness", from: "denied", to: "present", evidenceText: "નબળાઈ ફરી થઈ છે" }],
        acknowledgementIntent: { type: "correction_noted", evidenceText: "નબળાઈ ફરી થઈ છે" } }) },
    { name: "v3 local denial", context: { currentUnresolvedQuestion: null, currentSymptoms: [],
      latestPatientMessage: "માથામાં દુખે છે પરંતુ ઉલટી બિલકુલ નથી" },
      output: base({ englishMeaning: "My head hurts but I am not vomiting.",
        interactionSignals: signals({ newInformation: true, denial: true }),
        symptomAssertions: [
          { symptomId: "headache", status: "present", duration: null, severity: null, attributes: {}, evidenceText: "માથામાં દુખે છે" },
          { symptomId: "vomiting", status: "denied", duration: null, severity: null, attributes: {}, evidenceText: "ઉલટી બિલકુલ નથી" }],
        acknowledgementIntent: { type: "information_noted", evidenceText: "માથામાં દુખે છે" } }) },
    { name: "v3 process plus symptom", context: { currentUnresolvedQuestion: {
      questionKey: "general:additionalSymptoms", content: "બીજી તકલીફ છે?" }, currentSymptoms: [],
      latestPatientMessage: "આ માહિતી કેમ જોઈએ? મને ચક્કર પણ થાય છે" },
      output: base({ englishMeaning: "Why is this needed? I also feel dizzy.",
        suggestedDialogueAction: "answer_patient_question", interactionSignals: signals({ patientQuestion: true, newInformation: true }),
        questionReference: { questionKey: "general:additionalSymptoms", isEcho: false, answersQuestion: false },
        patientQuestion: { category: "process", evidenceText: "આ માહિતી કેમ જોઈએ?" },
        symptomAssertions: [{ symptomId: "dizziness", status: "present", duration: null, severity: null, attributes: {}, evidenceText: "ચક્કર પણ થાય છે" }],
        acknowledgementIntent: { type: "patient_question_noted", evidenceText: "આ માહિતી કેમ જોઈએ?" } }) },
  ];
}

export function buildInterpreterV3Prompt(input) {
  const schema = buildInterpreterV3JsonSchema(input.allowedSymptoms);
  return [
    "Interpret the latest Gujarati patient statement as grounded structured evidence for professional review. Never diagnose, treat, triage or assign urgency.",
    "PRIORITIES\n1. Interpret latestPatientMessage in currentUnresolvedQuestion context.\n2. Preserve each expressed symptom, denial, correction, answer and patient question.\n3. Invent nothing. Return one schema-valid JSON object.",
    "PROCEDURE\n1. Classify all intents, including combinations.\n2. Use deterministicAnswer only for its exact currentUnresolvedQuestion. Otherwise resolve short answers from that question. Numbers answer numeric questions; Gujarati number words with વાર/વખત give numeric frequency. Only for frequency, complete expressions ઓછી વાર and બહુ વાર map internally to few and many; never invent a count. Duration needs a unit/expression such as કાલથી or ત્રણ દિવસથી. Severity words હળવો, મધ્યમ, સખત and ગંભીર apply only when stated.\n3. Split clauses; negation applies only to its grammatical clause.\n4. Corrections require exact current from/to and one matching assertion.\n5. Ground every value in an exact latest-message substring.\n6. Preserve mixed intents: questions do not erase symptoms; corrections do not erase independent answers.\n7. Suggest only a candidateQuestions key. Output JSON only.",
    "GROUNDING\nA pure contextual duration, frequency, severity, boolean or attribute answer belongs in questionAnswer without manufacturing a symptom assertion. An assertion requires independently expressed symptom evidence. Validate assertion duration and severity against the same evidence. Never use assistant wording as patient evidence or infer a symptom because it appears in the catalog/question. Unsupported complaints go to unmappedFindings; patient questions go only to patientQuestion. acknowledgementIntent may reference only accepted exact evidence and contains no free-form reply.",
    "SAFETY\nNever output diagnosis, differential diagnosis, medication, treatment, recommendation, triage, priority, urgency, disposition, fabricated facts/keys, or prose outside JSON. suggestedDialogueAction and suggestedQuestionKey are non-authoritative suggestions.",
    `COMPLETE V3 JSON SCHEMA\n${JSON.stringify(schema)}`,
    `COMPLETE HELD-OUT V3 EXAMPLES\n${JSON.stringify(getInterpreterV3Examples())}`,
    `<<<BEGIN CURRENT TURN DATA>>>\n${JSON.stringify(input)}\n<<<END CURRENT TURN DATA>>>`,
  ].join("\n\n");
}

export function buildInterpreterV3OllamaPrompt(input) {
  const schema = buildInterpreterV3JsonSchema(input.allowedSymptoms);
  return [
    "You are a Gujarati clinical conversation interpreter running locally. Return JSON only. Interpret context; never diagnose, treat, triage, assign urgency, or invent facts.",
    "Use the latest patient message, unresolved question, deterministic contextual answer, current symptoms, recent role/key history, and ordered candidate questions. A contextual answer does not independently assert a symptom. Split clauses so negation stays local. Corrections need one exact current-state correction and one matching assertion. Preserve mixed patient questions and clinical facts. Ground every assertion, answer, correction, patient question, unmapped finding, and acknowledgement intent in an exact latest-message substring.",
    "Numeric frequency stays numeric; complete qualitative frequency expressions map only to few/many. Duration needs a time unit or independently canonicalizable expression. Unknown or uncertain findings never enter supported symptom assertions. Unsupported complaints belong only in unmappedFindings. Suggest only a supplied candidate key. suggested fields are non-authoritative. No prose outside JSON.",
    `CANONICAL SCHEMA V3\n${JSON.stringify(schema)}`,
    `CANONICAL MEANING EXAMPLES\n${JSON.stringify(getInterpreterV3Examples())}`,
    `CURRENT TURN\n${JSON.stringify(input)}`,
  ].join("\n\n");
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
  const emptySignals = {
    answer: false, newInformation: false, correction: false, denial: false,
    patientQuestion: false, confusion: false, questionEcho: false,
    refusal: false, unknown: false,
  };
  const complete = (overrides) => ({
    schemaVersion: 2,
    detectedLanguage: "Gujarati",
    englishMeaning: "Statement.",
    interactionType: "new_information",
    interactionSignals: { ...emptySignals, newInformation: true },
    questionReference: { questionKey: null, isEcho: false, answersQuestion: false },
    questionAnswer: null,
    symptomAssertions: [],
    corrections: [],
    unmappedFindings: [],
    reply: { gujarati: "ઠીક.", english: "OK." },
    needsClarification: false,
    confidence: 0.9,
    ...overrides,
  });
  return [
    {
      name: "contextual frequency",
      context: {
        currentUnresolvedQuestion: { questionKey: "symptom:diarrhea:frequency", content: "આજે પાતળા ઝાડા કેટલી વાર થયા?" },
        currentSymptoms: [{ id: "diarrhea", present: true, attributes: {} }],
        latestPatientMessage: "આજે ત્રણ વાર થયા",
      },
      output: complete({
        englishMeaning: "It happened three times today.",
        interactionType: "answer",
        interactionSignals: { ...emptySignals, answer: true },
        questionReference: { questionKey: "symptom:diarrhea:frequency", isEcho: false, answersQuestion: true },
        questionAnswer: { questionKey: "symptom:diarrhea:frequency", answerType: "frequency", value: 3, evidenceText: "ત્રણ વાર" },
        symptomAssertions: [],
      }),
    },
    {
      name: "current answer",
      context: {
        recentConversation: [{ role: "assistant", content: "ચક્કર ક્યારથી આવે છે?", questionKey: "symptom:dizziness:duration" }],
        currentUnresolvedQuestion: { questionKey: "symptom:dizziness:duration", content: "ચક્કર ક્યારથી આવે છે?" },
        currentSymptoms: [{ id: "dizziness", present: true, duration: null }],
        latestPatientMessage: "ગઈ રાતથી",
      },
      output: complete({
        englishMeaning: "Since last night.", interactionType: "answer",
        interactionSignals: { ...emptySignals, answer: true },
        questionReference: { questionKey: "symptom:dizziness:duration", isEcho: false, answersQuestion: true },
        questionAnswer: { questionKey: "symptom:dizziness:duration", answerType: "duration", value: "since last night", evidenceText: "ગઈ રાતથી" },
        symptomAssertions: [],
      }),
    },
    {
      name: "correction plus answer",
      context: {
        recentConversation: [{ role: "assistant", content: "નબળાઈ કેટલી છે?", questionKey: "symptom:weakness:severity" }],
        currentUnresolvedQuestion: { questionKey: "symptom:weakness:severity", content: "નબળાઈ કેટલી છે?" },
        currentSymptoms: [{ id: "weakness", present: false, severity: null }],
        latestPatientMessage: "નબળાઈ પાછી આવી છે અને ગંભીર છે",
      },
      output: complete({
        englishMeaning: "The weakness has returned and is severe.", interactionType: "correction",
        interactionSignals: { ...emptySignals, answer: true, correction: true },
        questionReference: { questionKey: "symptom:weakness:severity", isEcho: false, answersQuestion: true },
        questionAnswer: { questionKey: "symptom:weakness:severity", answerType: "severity", value: "severe", evidenceText: "ગંભીર" },
        symptomAssertions: [{ symptomId: "weakness", status: "present", duration: null, severity: "severe", attributes: { chills: null }, evidenceText: "નબળાઈ પાછી આવી છે અને ગંભીર છે" }],
        corrections: [{ symptomId: "weakness", from: "denied", to: "present", evidenceText: "નબળાઈ પાછી આવી છે" }],
      }),
    },
    {
      name: "boolean denial",
      context: {
        currentUnresolvedQuestion: { questionKey: "symptom:cough:blood", content: "ઉધરસ સાથે લોહી આવ્યું?" },
        currentSymptoms: [{ id: "cough", present: true, attributes: {} }],
        latestPatientMessage: "ના, લોહી જોયું નથી",
      },
      output: complete({
        englishMeaning: "No, I did not see blood.", interactionType: "answer",
        interactionSignals: { ...emptySignals, answer: true, denial: true },
        questionReference: { questionKey: "symptom:cough:blood", isEcho: false, answersQuestion: true },
        questionAnswer: { questionKey: "symptom:cough:blood", answerType: "boolean", value: false, evidenceText: "ના" },
        symptomAssertions: [],
      }),
    },
    {
      name: "presence correction without requested duration",
      context: { recentConversation: [{ role: "assistant", content: "ઉધરસ કેટલા સમયથી છે?", questionKey: "symptom:cough:duration" }], currentUnresolvedQuestion: { questionKey: "symptom:cough:duration", content: "ઉધરસ કેટલા સમયથી છે?" }, currentSymptoms: [{ id: "cough", present: false }], latestPatientMessage: "હવે ઉધરસ ફરી ચાલુ થઈ છે" },
      output: complete({
        englishMeaning: "The cough has started again.", interactionType: "correction",
        interactionSignals: { ...emptySignals, correction: true },
        questionReference: { questionKey: "symptom:cough:duration", isEcho: false, answersQuestion: false },
        symptomAssertions: [{ symptomId: "cough", status: "present", duration: null, severity: null, attributes: { chills: null }, evidenceText: "ઉધરસ ફરી ચાલુ થઈ છે" }],
        corrections: [{ symptomId: "cough", from: "denied", to: "present", evidenceText: "ઉધરસ ફરી ચાલુ થઈ છે" }],
        needsClarification: true,
      }),
    },
    {
      name: "multi-symptom clause negation",
      context: { latestPatientMessage: "માથું દુખે છે પણ ચક્કર નથી આવતા" },
      output: complete({
        englishMeaning: "My head hurts but I am not dizzy.",
        questionReference: { questionKey: null, isEcho: false, answersQuestion: false },
        symptomAssertions: [
          { symptomId: "headache", status: "present", duration: null, severity: null, attributes: { chills: null }, evidenceText: "માથું દુખે છે" },
          { symptomId: "dizziness", status: "denied", duration: null, severity: null, attributes: { chills: null }, evidenceText: "ચક્કર નથી આવતા" },
        ],
      }),
    },
    {
      name: "answer plus additional symptom",
      context: { currentUnresolvedQuestion: { questionKey: "symptom:fever:severity", content: "તાવ કેટલો છે?" }, currentSymptoms: [{ id: "fever", present: true }], latestPatientMessage: "તાવ હળવો છે અને માથું પણ દુખે છે" },
      output: complete({
        englishMeaning: "The fever is mild and my head also hurts.", interactionType: "answer",
        interactionSignals: { ...emptySignals, answer: true, newInformation: true },
        questionReference: { questionKey: "symptom:fever:severity", isEcho: false, answersQuestion: true },
        questionAnswer: { questionKey: "symptom:fever:severity", answerType: "severity", value: "mild", evidenceText: "હળવો" },
        symptomAssertions: [
          { symptomId: "fever", status: "present", duration: null, severity: "mild", attributes: { chills: null }, evidenceText: "તાવ હળવો છે" },
          { symptomId: "headache", status: "present", duration: null, severity: null, attributes: { chills: null }, evidenceText: "માથું પણ દુખે છે" },
        ],
      }),
    },
    {
      name: "process question plus symptom",
      context: { currentUnresolvedQuestion: { questionKey: "symptom:weakness:duration", content: "નબળાઈ ક્યારથી છે?" }, currentSymptoms: [{ id: "weakness", present: true }], latestPatientMessage: "આ જાણવું શા માટે જરૂરી છે? સાથે ચક્કર પણ આવે છે" },
      output: complete({
        englishMeaning: "Why is that necessary to know? I also feel dizzy.", interactionType: "patient_question",
        interactionSignals: { ...emptySignals, patientQuestion: true, newInformation: true },
        questionReference: { questionKey: "symptom:weakness:duration", isEcho: false, answersQuestion: false },
        symptomAssertions: [{ symptomId: "dizziness", status: "present", duration: null, severity: null, attributes: { chills: null }, evidenceText: "ચક્કર પણ આવે છે" }],
        needsClarification: true,
      }),
    },
    {
      name: "historical echo",
      context: {
        recentConversation: [
          { role: "assistant", content: "ઉધરસ ક્યારથી છે?", questionKey: "symptom:cough:duration" },
          { role: "assistant", content: "તાવ કેટલો છે?", questionKey: "symptom:fever:severity" },
        ],
        currentUnresolvedQuestion: { questionKey: "symptom:fever:severity", content: "તાવ કેટલો છે?" },
        latestPatientMessage: "ઉધરસ ક્યારથી છે?",
      },
      output: complete({
        interactionType: "question_echo",
        interactionSignals: { ...emptySignals, questionEcho: true },
        questionReference: { questionKey: "symptom:cough:duration", isEcho: true, answersQuestion: false },
        needsClarification: true,
      }),
    },
  ];
}

export function buildInterpreterPrompt(input) {
  const schema = buildInterpreterJsonSchema(input.allowedSymptoms);
  return [
    "You are a Gujarati clinical conversation interpreter. You convert the patient’s latest statement into structured evidence for professional review. You do not diagnose, recommend treatment or determine triage.",
    "PRIORITIES\n1. Interpret the latest message relative to the current unresolved question.\n2. Preserve all independently expressed symptoms, denials and corrections.\n3. Never invent information.\n4. Never repeat a question whose usable answer appears in the latest message.\n5. Return only one schema-valid JSON object.",
    "PROCEDURE\n1. Identify answer, new information, correction, denial, patient question, echo, confusion, refusal, or a combination.\n2. Resolve short answers only against currentUnresolvedQuestion.\n3. Split coordinated clauses; apply Gujarati negation only to its grammatical clause.\n4. Compare explicit symptom changes with currentSymptoms.\n5. Extract values only from exact latest-message evidence.\n6. Put real unsupported complaints in unmappedFindings.\n7. Decide whether the unresolved question received a usable answer.\n8. Produce the required JSON with no prose.",
    "CONTEXT RULES\n1. Bare numbers answer numeric questions only. For a frequency question, 2, ૨, બે, બે વાર, and બે વખત mean numeric 2.\n2. A number is not a duration without a supported duration unit or expression. કાલથી, બે દિવસથી, and equivalent expressions may answer duration.\n3. ના and નથી depend on the exact question and clause.\n4. હળવો, મધ્યમ, વધારે, and ગંભીર map only to severity when answering severity or directly describing a symptom.\n5. પેટ માં and પેટમાં may express the same symptom; preserve the original evidence spelling.\n6. હવે તાવ નથી changes fever to denied; it does not answer fever duration.\n7. A message may answer the question and add another symptom. A patient question may coexist with clinical information.\n8. Compare the latest message with every recent assistant question, not only the current one. A matching or paraphrased assistant question is question_echo; a genuinely new patient question is patient_question. An older-question echo does not answer currentUnresolvedQuestion.\n9. Vague wording is uncertain and needs clarification; never fabricate a value.",
    "GROUNDING AND PRECEDENCE\n1. Every evidenceText and unmapped originalText must be an exact non-empty substring of latestPatientMessage. Never use assistant text as patient evidence.\n2. Never infer duration, severity, frequency, or attributes from an assistant question. Never create an allowed symptom merely because it appears in the catalog or question.\n3. Patient question or echo does not erase valid symptom information. Correction does not erase an independent answer. Denial is clause-local. New information survives when the unresolved question remains unanswered.\n4. questionReference describes relationship to the unresolved question. questionAnswer contains only its usable answer. symptomAssertions contains every supported symptom state. corrections contains explicit state changes. unmappedFindings contains real complaints without a supported catalog ID.\n5. Information origin is the patient only when grounded in latestPatientMessage. extractionMethod is how the interpreter derived it; neither concept authorizes invented JSON fields.",
    "OUTPUT RULES\n1. Use only IDs listed in allowedSymptoms. Unsupported complaints receive no forced catalog assertion.\n2. questionReference.questionKey is null or an exact assistant key from context. answersQuestion=true refers only to currentUnresolvedQuestion and requires a usable questionAnswer.\n3. questionAnswer is required and object-or-null. Frequency value is numeric. A presence correction alone cannot answer duration, severity, frequency, or an attribute.\n4. Copy correction.from exactly from currentSymptoms: present=true is present; present=false is denied; unclear is unknown or uncertain.\n5. All schema fields are required. Use explicit nulls and empty arrays. Never add fields.\n6. Primary interactionType precedence is refusal > confusion > questionEcho > patientQuestion > correction > answer > denial > newInformation > unknown.\n7. Prohibited: diagnosis, differential diagnosis, medication or treatment advice, triage priority or urgency, fabricated symptoms, fabricated question keys, copied example content, or explanations outside JSON.",
    `COMPLETE JSON SCHEMA — EVERY NESTED REQUIRED FIELD AND NULL RULE\n${JSON.stringify(schema)}`,
    `COMPLETE CONTEXTUAL EXAMPLES\n${JSON.stringify(getInterpreterExamples())}`,
    `<<<BEGIN CURRENT TURN DATA>>>\nLATEST_PATIENT_MESSAGE\n${JSON.stringify(input.latestPatientMessage)}\nRECENT_CONVERSATION\n${JSON.stringify(input.recentConversation)}\nCURRENT_SYMPTOM_STATE\n${JSON.stringify(input.currentSymptoms)}\nCURRENT_UNRESOLVED_QUESTION\n${JSON.stringify(input.currentUnresolvedQuestion)}\nALLOWED_SYMPTOMS\n${JSON.stringify(input.allowedSymptoms)}\n<<<END CURRENT TURN DATA>>>`,
    "Return one schema-valid JSON object now. Do not output prose.",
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

export async function callShadowProvider(prompt, {
  timeoutMs, provider = "groq", responseSchema = null,
  ollamaConfig = CONVERSATIONAL_INTERPRETER_OFFLINE_CONFIG,
} = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    if (provider === "ollama") {
      if (!isLoopbackOllamaUrl(ollamaConfig.url)) {
        const error = new Error("Offline Ollama URL must be loopback-only.");
        error.code = "OLLAMA_NON_LOCAL_URL";
        throw error;
      }
      const response = await fetch(`${ollamaConfig.url}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: ollamaConfig.model, prompt, stream: false, format: "json",
          keep_alive: ollamaConfig.keepAlive,
          options: {
            temperature: 0, seed: 42,
            num_predict: Math.min(900, ollamaConfig.numPredict),
            num_ctx: ollamaConfig.numCtx,
          },
        }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Ollama status ${response.status}`);
      const raw = await response.json();
      return { text: raw.response, provider: "ollama", model: ollamaConfig.model };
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
  schemaVersion = 2,
}) {
  const interpreterInput = createInterpreterInput(input);
  const prompt = schemaVersion === 3
    ? provider === "ollama"
      ? buildInterpreterV3OllamaPrompt(clone(interpreterInput))
      : buildInterpreterV3Prompt(clone(interpreterInput))
    : buildInterpreterPrompt(clone(interpreterInput));
  const responseSchema = schemaVersion === 3
    ? buildInterpreterV3JsonSchema(interpreterInput.allowedSymptoms)
    : buildInterpreterJsonSchema(interpreterInput.allowedSymptoms);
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
    candidateQuestions: interpreterInput.candidateQuestions,
  });
  if (validation.structural || !validation.interpretation || validation.interpretation.schemaVersion !== schemaVersion) {
    const error = new Error("The conversational interpreter response failed validation.");
    error.code = "INTERPRETER_VALIDATION_FAILED";
    error.warningCodes = validation.warnings.map(({ code }) => code);
    throw error;
  }
  if (provider === "ollama" && validation.status !== "valid") {
    const error = new Error("The offline interpreter response was not fully consistent.");
    error.code = "INTERPRETER_VALIDATION_FAILED";
    error.warningCodes = validation.warnings.map(({ code }) => code);
    throw error;
  }
  return {
    interpretation: validation.interpretation,
    validation,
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
