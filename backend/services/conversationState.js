import { validateFieldAnswer } from "./answerValidator.js";
import { SYMPTOM_CATALOG } from "../config/symptomCatalog.js";

export const CONVERSATION_STATE_SCHEMA_VERSION = 1;
const SLOT_PRIORITY = ["contradiction", "duration", "currentStatus", "severity", "onset", "progression"];
const clean = (value, limit = 2000) => typeof value === "string" ? value.trim().slice(0, limit) : "";
const object = (value) => value && typeof value === "object" && !Array.isArray(value) ? value : null;

export function createConversationState(now = new Date().toISOString()) {
  return { schemaVersion: CONVERSATION_STATE_SCHEMA_VERSION, symptoms: {}, generalAnswers: {}, unresolvedQuestions: [], resolvedQuestions: [], lastQuestion: null, updatedAt: now };
}

export function normalizeConversationState(value) {
  if (!object(value) || value.schemaVersion !== CONVERSATION_STATE_SCHEMA_VERSION || !object(value.symptoms)) return createConversationState();
  const state = createConversationState(clean(value.updatedAt) || new Date().toISOString());
  for (const [id, symptom] of Object.entries(value.symptoms)) {
    if (!SYMPTOM_CATALOG[id] || !object(symptom)) continue;
    state.symptoms[id] = {
      present: typeof symptom.present === "boolean" ? symptom.present : null,
      currentStatus: ["present", "absent", "historical", "unclear"].includes(symptom.currentStatus) ? symptom.currentStatus : "unclear",
      duration: symptom.duration ?? null, durationMetadata: object(symptom.durationMetadata), severity: symptom.severity ?? null,
      attributes: object(symptom.attributes) ? { ...symptom.attributes } : {},
      onset: symptom.onset ?? null, progression: symptom.progression ?? null,
      associatedFindings: Array.isArray(symptom.associatedFindings) ? symptom.associatedFindings.slice(0, 20) : [],
      confidence: Number.isFinite(symptom.confidence) ? symptom.confidence : null,
      needsClarification: Array.isArray(symptom.needsClarification) ? symptom.needsClarification.filter((item) => SLOT_PRIORITY.includes(item)) : [],
      evidence: Array.isArray(symptom.evidence) ? symptom.evidence.slice(-30).map((item) => ({ source: ["initial-complaint", "typed", "voice"].includes(item?.source) ? item.source : "typed", text: clean(item?.text), timestamp: clean(item?.timestamp) || null, statusAtTurn: ["present", "absent", "historical", "unclear"].includes(item?.statusAtTurn) ? item.statusAtTurn : "unclear" })).filter((item) => item.text) : [],
    };
  }
  state.unresolvedQuestions = Array.isArray(value.unresolvedQuestions) ? value.unresolvedQuestions.filter(object).slice(-20) : [];
  state.generalAnswers = object(value.generalAnswers) ? {
    ...(typeof value.generalAnswers.additionalSymptoms === "boolean"
      ? { additionalSymptoms: value.generalAnswers.additionalSymptoms }
      : {}),
  } : {};
  state.resolvedQuestions = Array.isArray(value.resolvedQuestions)
    ? [...new Set(value.resolvedQuestions.map((item) => clean(item, 200)).filter(isKnownQuestionKey))]
    : [];
  state.lastQuestion = object(value.lastQuestion) ? value.lastQuestion : null;
  return state;
}

function statusOf(symptom) {
  if (symptom.temporalStatus === "historical") return symptom.present === false ? "historical" : "historical";
  if (symptom.present === true) return "present";
  if (symptom.present === false) return "absent";
  return "unclear";
}

function evidenceSource(source) { return source === "voice" ? "voice" : source === "initial-complaint" ? "initial-complaint" : "typed"; }
function questionTarget(key) {
  const normalizedKey = clean(key, 200);
  if (normalizedKey === "general:additionalSymptoms") return { symptomId: null, field: "additionalSymptoms", key: normalizedKey };
  const parts = normalizedKey.split(":");
  return parts[0] === "symptom" && parts.length >= 3 ? { symptomId: parts[1], field: parts.slice(2).join(":"), key: normalizedKey } : null;
}

function isKnownQuestionKey(key) {
  const target = questionTarget(key);
  if (!target) return false;
  if (target.symptomId === null) return target.key === "general:additionalSymptoms";
  const entry = SYMPTOM_CATALOG[target.symptomId];
  return Boolean(entry) && (SLOT_PRIORITY.includes(target.field)
    || entry.followUps.some(({ field }) => field === target.field));
}

export function seedConversationStateFromInitialComplaint(stateInput, context, now = new Date().toISOString()) {
  const state = normalizeConversationState(stateInput); if (!object(context)) return state;
  for (const finding of Array.isArray(context.findings) ? context.findings : []) {
    if (!SYMPTOM_CATALOG[finding?.symptomId || finding?.id]) continue;
    const id = finding.symptomId || finding.id; const previous = state.symptoms[id] || {};
    const present = typeof finding.present === "boolean" ? finding.present : null; const currentStatus = present === true ? "present" : present === false ? "absent" : "unclear";
    state.symptoms[id] = { present, currentStatus, duration: finding.duration ?? previous.duration ?? null, durationMetadata: object(finding.durationMetadata) || previous.durationMetadata || null, severity: finding.severity ?? previous.severity ?? null, attributes: { ...(previous.attributes || {}), ...(object(finding.attributes) || {}) }, onset: finding.onset ?? previous.onset ?? null, progression: finding.progression ?? previous.progression ?? null, associatedFindings: previous.associatedFindings || [], confidence: Number.isFinite(finding.confidence) ? finding.confidence : previous.confidence ?? null, needsClarification: [...new Set([...(previous.needsClarification || []), "currentStatus"])], evidence: [...(previous.evidence || []), { source: "initial-complaint", text: clean(context.originalText), timestamp: now, statusAtTurn: currentStatus }].slice(-30) };
  }
  state.updatedAt = now; return state;
}

export function updateConversationState({ state: inputState, symptoms = [], patientMessage = "", source = "typed", timestamp = new Date().toISOString(), priorQuestion = null, nextQuestion = null, initialComplaintContext = null }) {
  let state = seedConversationStateFromInitialComplaint(inputState, initialComplaintContext, timestamp);
  const target = questionTarget(priorQuestion?.questionKey || state.lastQuestion?.questionKey);
  if (target && (target.symptomId === null || state.symptoms[target.symptomId])) {
    const answer = validateFieldAnswer({ field: target.field, patientText: patientMessage });
    if (answer.valid) {
      if (target.symptomId === null) state.generalAnswers[target.field] = answer.value;
      else if (target.field === "currentStatus") {
        state.symptoms[target.symptomId].present = answer.value;
        state.symptoms[target.symptomId].currentStatus = answer.value ? "present" : "absent";
      } else if (["duration", "severity", "onset", "progression"].includes(target.field)) state.symptoms[target.symptomId][target.field] = answer.value;
      else state.symptoms[target.symptomId].attributes = { ...(state.symptoms[target.symptomId].attributes || {}), [target.field]: answer.value };
      state.resolvedQuestions = [...new Set([...state.resolvedQuestions, target.key])];
      state.unresolvedQuestions = state.unresolvedQuestions.filter((item) => item.questionKey !== target.key);
    }
  }
  for (const symptom of Array.isArray(symptoms) ? symptoms : []) {
    if (!SYMPTOM_CATALOG[symptom?.id]) continue; const previous = state.symptoms[symptom.id] || {};
    const present = typeof symptom.present === "boolean" ? symptom.present : previous.present ?? null;
    const currentStatus = statusOf({ ...symptom, present }); const changed = previous.currentStatus && previous.currentStatus !== currentStatus;
    const duration = symptom.duration ?? previous.duration ?? null;
    const severity = symptom.severity ?? previous.severity ?? null;
    const attributes = { ...(previous.attributes || {}), ...(object(symptom.attributes) || {}) };
    const onset = symptom.onset ?? previous.onset ?? null;
    const progression = symptom.progression ?? previous.progression ?? null;
    const needs = [...(previous.needsClarification || [])];
    if (changed) needs.push("contradiction");
    if (present === true && !duration) needs.push("duration");
    if (present === null || symptom.uncertain) needs.push("currentStatus");
    if (present === true && !severity) needs.push("severity");
    state.symptoms[symptom.id] = { present, currentStatus, duration, durationMetadata: object(symptom.durationMetadata) || previous.durationMetadata || null, severity, attributes, onset, progression, associatedFindings: previous.associatedFindings || [], confidence: Number.isFinite(symptom.confidence) ? symptom.confidence : previous.confidence ?? null, needsClarification: [...new Set(needs.filter((slot) => !state.resolvedQuestions.includes(`symptom:${symptom.id}:${slot}`)))], evidence: [...(previous.evidence || []), { source: evidenceSource(source), text: clean(patientMessage), timestamp, statusAtTurn: currentStatus }].filter((item) => item.text).slice(-30) };
  }
  if (nextQuestion?.questionKey) {
    const targetQuestion = questionTarget(nextQuestion.questionKey); state.lastQuestion = { questionKey: nextQuestion.questionKey, type: nextQuestion.questionType || targetQuestion?.field || "general", symptomId: targetQuestion?.symptomId || null, askedAt: timestamp };
    if (!state.resolvedQuestions.includes(nextQuestion.questionKey)) state.unresolvedQuestions = [...state.unresolvedQuestions.filter((item) => item.questionKey !== nextQuestion.questionKey), state.lastQuestion].slice(-20);
  } else state.lastQuestion = null;
  state.updatedAt = timestamp; return state;
}

const TEMPLATES = {
  English: { duration: "How long have you had {symptom}?", currentStatus: "Are you having {symptom} now?", severity: "Is {symptom} mild, moderate, or severe?", onset: "When did {symptom} begin?", progression: "Is {symptom} getting better, worse, or staying the same?", contradiction: "To confirm, are you having {symptom} now?" },
  Gujarati: { duration: "તમને {symptom} કેટલા સમયથી છે?", currentStatus: "શું તમને અત્યારે પણ {symptom} છે?", severity: "{symptom} થોડું છે, મધ્યમ છે કે વધારે છે?", onset: "{symptom} ક્યારે શરૂ થયું?", progression: "{symptom} ઓછું થાય છે, વધે છે કે એવું જ રહે છે?", contradiction: "ખાતરી માટે પૂછું છું, શું તમને અત્યારે {symptom} છે?" },
  "Romanized Gujarati": { duration: "Tamne {symptom} ketla samay thi chhe?", currentStatus: "Tamne atyare {symptom} chhe?", severity: "{symptom} halvu, madhyam ke gambhir chhe?", onset: "{symptom} kyare sharu thayu?", progression: "{symptom} ochhu thay chhe, vadhe chhe ke sarkhu chhe?", contradiction: "Khatri mate, tamne atyare {symptom} chhe?" },
  Hindi: { duration: "आपको {symptom} कब से है?", currentStatus: "क्या अभी {symptom} है?", severity: "{symptom} हल्का, मध्यम या गंभीर है?", onset: "{symptom} कब शुरू हुआ?", progression: "{symptom} बेहतर, बदतर या वैसा ही है?", contradiction: "पुष्टि के लिए, क्या अभी {symptom} है?" },
  Hinglish: { duration: "Aapko {symptom} kab se hai?", currentStatus: "Kya abhi {symptom} hai?", severity: "{symptom} mild, moderate ya severe hai?", onset: "{symptom} kab shuru hua?", progression: "{symptom} better, worse ya same hai?", contradiction: "Confirm karne ke liye, kya abhi {symptom} hai?" },
};

export function selectDeterministicStateQuestion(stateInput, language = "English") {
  const state = normalizeConversationState(stateInput); const asked = new Set([...state.resolvedQuestions, ...state.unresolvedQuestions.map((item) => item.questionKey)]);
  for (const slot of SLOT_PRIORITY) for (const [symptomId, symptom] of Object.entries(state.symptoms)) {
    if (!symptom.needsClarification.includes(slot)) continue; const key = `symptom:${symptomId}:${slot}`; if (asked.has(key)) continue;
    const label = SYMPTOM_CATALOG[symptomId]?.displayName || symptomId; const templates = TEMPLATES[language] || TEMPLATES.English;
    return { questionKey: key, questionType: slot, symptomId, message: templates[slot].replace("{symptom}", label), source: "deterministic-conversation-state" };
  }
  return null;
}

export const OFFLINE_CONVERSATION_TEMPLATES = TEMPLATES;
