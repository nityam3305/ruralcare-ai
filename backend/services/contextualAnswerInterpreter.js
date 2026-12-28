import { normalizeClinicalText } from "../utils/textNormalizer.js";

const NUMBER_WORDS = new Map([
  ["zero", 0], ["one", 1], ["two", 2], ["three", 3], ["four", 4], ["five", 5],
  ["six", 6], ["seven", 7], ["eight", 8], ["nine", 9], ["ten", 10],
  ["ek", 1], ["be", 2], ["tran", 3], ["char", 4], ["panch", 5], ["chh", 6],
]);

const clean = (value) => typeof value === "string" ? value.trim() : "";
const result = (recognized, value = null, confidence = 0, interpretationType = "unknown") =>
  ({ recognized, value, confidence, interpretationType });

function normalizedNumberText(rawAnswer) {
  return normalizeClinicalText(rawAnswer).split(/\s+/).map((token) => {
    if (/^\d+$/.test(token)) return token;
    return NUMBER_WORDS.has(token) ? String(NUMBER_WORDS.get(token)) : token;
  }).join(" ");
}

function contextualFrequency(rawAnswer) {
  const text = normalizedNumberText(rawAnswer);
  if (/\b(?:not|no|never)\s+(?:once|twice|\d+)\b/i.test(text)) return result(false);
  // A time span is not a frequency: "two days" and "twice in three days"
  // cannot be safely converted into occurrences per day.
  if (/\b(?:minutes?|hours?|days?|weeks?|months?|years?)\b/i.test(text) &&
      !/\b(?:per|a|each|every)\s+day\b/i.test(text)) return result(false);
  const numbers = [...text.matchAll(/\d+/g)].map((match) => Number(match[0]));
  if (numbers.length === 2 && /\d\s*(?:-|to|thi)\s*\d/i.test(text) && numbers[0] >= 0 && numbers[1] >= numbers[0]) {
    return result(true, { type: "range", min: numbers[0], max: numbers[1], unit: "times_per_day" }, 1, "deterministic");
  }
  if (numbers.length === 1 && Number.isFinite(numbers[0])) return result(true, numbers[0], 1, "deterministic");
  return result(false);
}

function contextualDuration(rawAnswer) {
  const text = normalizedNumberText(rawAnswer);
  if (/\b(?:not|no|never|isnt|wasnt)\s+(?:about\s+|around\s+)?(?:a\s+)?(?:few|1|one)\s+(?:minutes?|hours?|days?|weeks?|months?|years?)\b/i.test(text)) return result(false);
  const vague = text.match(/\b(?:a\s+)?few\s+(minutes?|hours?|days?|weeks?|months?|years?)\b/i);
  if (vague) return result(true, `a few ${vague[1].toLowerCase().replace(/s$/, "")}s`, 0.9, "deterministic");
  const approximate = text.match(/\b(?:a|an|one|1)\s+(minute|hour|day|week|month|year)\b/i);
  if (approximate && /\b(?:probably|perhaps|maybe|about|around|roughly|approximately)\b/i.test(text)) {
    return result(true, `about 1 ${approximate[1].toLowerCase()}`, 0.9, "deterministic");
  }
  const range = text.match(/(?:^|\s)(\d+)(?:\s*-\s*|\s+)(\d+)\s*(minutes?|hours?|days?|weeks?|months?|years?)(?:\s|$)/i);
  if (range) {
    const min = Number(range[1]); const max = Number(range[2]);
    if (min >= 0 && max >= min) return result(true, `${min}-${max} ${range[3].toLowerCase().replace(/s$/, "")}s`, 1, "deterministic");
  }
  const single = text.match(/(?:^|\s)(\d+)\s*(minutes?|hours?|days?|weeks?|months?|years?)(?:\s|$)/i);
  if (single) {
    const count = Number(single[1]); const unit = single[2].toLowerCase().replace(/s$/, "");
    return result(true, `${count} ${unit}${count === 1 ? "" : "s"}`, 1, "deterministic");
  }
  for (const [pattern, value] of [[/\bsince yesterday\b/, "since yesterday"], [/\bsince today\b/, "since today"], [/\bsince last night\b/, "since last night"], [/\bsince this morning\b/, "since this morning"]]) {
    if (pattern.test(text)) return result(true, value, 0.98, "deterministic");
  }
  return result(false);
}

function contextualSeverity(rawAnswer) {
  const text = normalizeClinicalText(rawAnswer);
  const words = text.split(/\s+/);
  const matches = ["mild", "moderate", "severe"].filter((value) => words.includes(value));
  // A keyword alone cannot resolve negation or contrasts such as "not severe"
  // and "mild yesterday but severe now". Ask the provider or clarify instead.
  if (matches.length !== 1 || /\b(?:not|no|never|isnt|isn't|wasnt|wasn't|neither|but|however|than)\b/i.test(text)) return result(false);
  if (matches.length === 1) return result(true, matches[0], 0.98, "deterministic");
  return result(false);
}

function contextualBoolean(rawAnswer, allowEmbeddedNegative = false) {
  const text = normalizeClinicalText(rawAnswer).replace(/\|/g, " ").trim();
  if (/\b(?:not sure|not certain|dont know|do not know|unsure|uncertain|maybe|perhaps)\b/i.test(text)) return result(false);
  if (/^(?:yes+|yeah+|yep+|yup+|ha|haan|present)$/.test(text)) return result(true, true, 0.98, "deterministic");
  if (/^(?:no+|nope|nah|not|na|nathi|nahi|nahin|absent)$/.test(text) ||
      (allowEmbeddedNegative && /(?:^|\s)(?:not|nathi|nahi|nahin)(?:\s|$)/.test(text))) return result(true, false, 0.98, "deterministic");
  return result(false);
}

function contextualProgression(rawAnswer) {
  const text = normalizeClinicalText(rawAnswer);
  if (/\b(?:not|no|never|isnt|isn't|wasnt|wasn't|but|however)\b/i.test(text)) return result(false);
  if (/\b(?:better|improving)\b/.test(text)) return result(true, "improving", 0.95, "deterministic");
  if (/\b(?:worse|worsening)\b/.test(text)) return result(true, "worsening", 0.95, "deterministic");
  if (/\b(?:same|unchanged)\b/.test(text)) return result(true, "unchanged", 0.95, "deterministic");
  return result(false);
}

export function interpretContextualAnswer({ questionKey, questionType, rawAnswer }) {
  const key = clean(questionKey);
  const field = clean(questionType) || (key.startsWith("symptom:") ? key.split(":").slice(2).join(":") : "");
  if (!key && !field) return result(false);
  if (!clean(rawAnswer)) return result(false);
  if (field === "frequency" || field === "frequency_count") return contextualFrequency(rawAnswer);
  if (field === "duration") return contextualDuration(rawAnswer);
  if (field === "severity") return contextualSeverity(rawAnswer);
  if (["currentStatus", "blood", "walkingDifficulty", "atRest", "radiation", "suddenOnset", "fainting", "additionalSymptoms"].includes(field)) return contextualBoolean(rawAnswer, field === "currentStatus");
  if (field === "onset") return contextualDuration(rawAnswer);
  if (field === "progression") return contextualProgression(rawAnswer);
  return result(false);
}

export function buildContextualClassificationPrompt({
  questionKey, questionType, symptomId, symptomName, patientLanguage, assistantQuestion, rawAnswer,
  translatedPatientAnswer = null, translationTrusted = false,
}) {
  const schemas = {
    frequency: "value is {type:exact|approximate,value:number,unit:times_per_day} or {type:range,min:number,max:number,unit:times_per_day}",
    duration: "value is {type:exact|approximate,value:number,unit:minutes|hours|days|weeks|months|years}, {type:range,min:number,max:number,unit}, {type:relative,value:string}, or {type:vague,value:string}",
    severity: "value is mild, moderate, or severe",
    currentStatus: "value is present, absent, or unclear",
    additionalSymptoms: "value is present or absent",
    progression: "value is improving, worsening, unchanged, or unclear",
    onset: "value uses the duration/relative-time schema and describes when the symptom began",
    type: "value is a short canonical string grounded only in the patient's answer",
    location: "value is a short canonical string grounded only in the patient's answer",
  };
  const booleanFields = ["blood", "walkingDifficulty", "atRest", "radiation", "suddenOnset", "fainting"];
  const allowedOutputSchema = schemas[questionType] ||
    (booleanFields.includes(questionType) ? "value is present, absent, or unclear" :
      "value is a short canonical string grounded only in the patient's answer");
  return [
    "You are interpreting ONE patient's answer to ONE known clinical question.",
    "Return JSON only with exactly: recognized, value, confidence.",
    `Question key: ${questionKey || "unknown"}. Question type: ${questionType}.`,
    `Active symptom: ${JSON.stringify({ id: symptomId || null, name: symptomName || symptomId || null })}.`,
    `Patient language: ${patientLanguage || "unknown"}. Assistant question: ${JSON.stringify(clean(assistantQuestion).slice(0, 500))}.`,
    `Allowed output schema: {"recognized":boolean,"value":...,"confidence":number}; ${allowedOutputSchema}.`,
    ...(questionType === "severity" ? [
      "Apply this language-independent intensity rubric to the meaning of the complete answer:",
      "mild = low intensity, slight, minimal, or clearly near the low end; moderate = intermediate intensity, noticeable but not extreme, explicitly middle/average, or described as between/not at either endpoint; severe = high, extreme, overwhelming, or clearly near the high end.",
      "Consider negation and contrast across the whole answer. Do not classify from one isolated intensity word when the complete statement contrasts or rejects an endpoint.",
    ] : []),
    "Interpret only the answer relevant to this question. Do not infer symptoms, diagnosis, treatment, medication, triage, urgency, advice, questions, or other state. Do not invent missing values. If uncertain return {\"recognized\":false,\"value\":null,\"confidence\":0}.",
    `Patient answer: ${JSON.stringify(clean(rawAnswer).slice(0, 500))}`,
    clean(translatedPatientAnswer)
      ? `Optional machine translation for supporting context only. It may be inaccurate; rawPatientAnswer, active question context, and patientLanguage are authoritative. translationTrusted=${translationTrusted === true}: ${JSON.stringify(clean(translatedPatientAnswer).slice(0, 500))}`
      : "Optional machine translation: unavailable.",
  ].join("\n");
}

function validateProviderValue(value, questionType) {
  if (questionType === "severity") return ["mild", "moderate", "severe"].includes(value) ? value : null;
  if (["currentStatus", "blood", "walkingDifficulty", "atRest", "radiation", "suddenOnset", "fainting", "additionalSymptoms"].includes(questionType)) {
    if (value === true || value === false) return value;
    if (["present", "absent", "unclear"].includes(value)) return value === "present" ? true : value === "absent" ? false : "unclear";
    return null;
  }
  if (questionType === "progression") return ["improving", "worsening", "unchanged", "unclear"].includes(value) ? value : null;
  if (["type", "location"].includes(questionType)) {
    const text = clean(value);
    return text && text.length <= 120 ? text : null;
  }
  if (questionType === "frequency" && Number.isFinite(value) && value >= 0) return value;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const keys = Object.keys(value);
  if (questionType === "frequency") {
    if (value.type === "range" && keys.every((key) => ["type", "min", "max", "unit"].includes(key)) &&
        Number.isFinite(value.min) && Number.isFinite(value.max) && value.min >= 0 && value.max >= value.min && value.unit === "times_per_day") return value;
    if (["exact", "approximate"].includes(value.type) && keys.every((key) => ["type", "value", "unit"].includes(key)) &&
        Number.isFinite(value.value) && value.value >= 0 && value.unit === "times_per_day") return value.type === "exact" ? value.value : value;
  }
  if (questionType === "duration" || questionType === "onset") {
    const units = ["minutes", "hours", "days", "weeks", "months", "years"];
    if (["exact", "approximate"].includes(value.type) && Number.isFinite(value.value) && value.value >= 0 && units.includes(value.unit))
      return value.type === "exact" ? `${value.value} ${value.unit.replace(/s$/, "")}${value.value === 1 ? "" : "s"}` : value;
    if (value.type === "range" && Number.isFinite(value.min) && Number.isFinite(value.max) && value.min >= 0 && value.max >= value.min && units.includes(value.unit)) return value;
    if (["relative", "vague"].includes(value.type) && clean(value.value)) return value;
  }
  return null;
}

export function validateNormalizedContextualValue(questionType, value) {
  if ((questionType === "duration" || questionType === "onset") && typeof value === "string") {
    const canonical = value.trim();
    if (/^(?:\d+(?:-\d+)?\s+(?:minutes?|hours?|days?|weeks?|months?|years?)|a few (?:minutes|hours|days|weeks|months|years)|about 1 (?:minute|hour|day|week|month|year)|since (?:yesterday|today|last night|this morning))$/i.test(canonical)) {
      return { valid: true, value: canonical };
    }
  }
  if (questionType === "frequency" &&
      ((Number.isFinite(value) && value >= 0) || value === "few" || value === "many")) {
    return { valid: true, value };
  }
  const canonical = validateProviderValue(value, questionType);
  return canonical === null ? { valid: false, value: null } : { valid: true, value: canonical };
}

export function validateContextualProviderResult(value, context) {
  if (!value || typeof value !== "object" || value.recognized !== true) return result(false);
  const keys = Object.keys(value);
  if (keys.some((key) => !["recognized", "value", "confidence"].includes(key)) ||
      !Number.isFinite(value.confidence) || value.confidence < 0.7 || value.confidence > 1) return result(false);
  const canonical = validateProviderValue(value.value, context.questionType);
  return canonical === null ? result(false) : result(true, canonical, value.confidence, "provider");
}

function obviousDeterministicFastPath(context) {
  const text = clean(context.rawAnswer);
  if (/^\s*\d+(?:\s*(?:-|\s|\p{L}+\s+)\s*\d+)?(?:\s+\p{L}+){0,2}\s*$/u.test(text)) return interpretContextualAnswer(context);
  if (/^(?:yes+|yeah+|yep+|yup+|no+|nope|nah|ha|haan|na|nathi|nahi|nahin)$/i.test(text)) return interpretContextualAnswer(context);
  return result(false);
}

export async function interpretContextualAnswerWithProvider(context, classify, { providerFirst = false } = {}) {
  const deterministic = interpretContextualAnswer(context);
  const fast = obviousDeterministicFastPath(context);
  if (fast.recognized || !providerFirst || typeof classify !== "function") {
    if (deterministic.recognized || typeof classify !== "function") return deterministic;
  }
  try {
    const raw = await classify(buildContextualClassificationPrompt(context));
    const value = typeof raw === "string" ? JSON.parse(raw) : raw;
    const provider = validateContextualProviderResult(value, context);
    return provider.recognized ? provider : deterministic;
  } catch {
    return deterministic;
  }
}

export function summarizeContextualInterpretations(cases = []) {
  const safe = Array.isArray(cases) ? cases : [];
  const rate = (items, predicate) => items.length ? items.filter(predicate).length / items.length : null;
  const sameValue = (left, right) => Object.is(left, right) ||
    (left && right && typeof left === "object" && typeof right === "object" && JSON.stringify(left) === JSON.stringify(right));
  const recognized = (item) => item?.result?.recognized === true && sameValue(item.result.value, item.expectedValue);
  const byType = (type) => safe.filter((item) => item.questionType === type);
  return {
    cases: safe.length,
    firstAttemptAcceptanceRate: rate(safe, recognized),
    numericContextualAnswerAccuracy: rate(safe.filter((item) => typeof item.expectedValue === "number"), recognized),
    durationContextualAnswerAccuracy: rate(byType("duration"), recognized),
    severityContextualAnswerAccuracy: rate(byType("severity"), recognized),
    noRepeatResolvedQuestionRate: rate(safe.filter((item) => Object.hasOwn(item, "questionRepeated")), (item) => !item.questionRepeated),
    providerFallbackSuccessRate: rate(safe.filter((item) => item.result?.interpretationType === "provider"), recognized),
    offlineFallbackSuccessRate: rate(safe.filter((item) => item.mode === "offline"), recognized),
  };
}
