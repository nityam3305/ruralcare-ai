import { normalizeClinicalText } from "../utils/textNormalizer.js";
import { interpretContextualAnswer, validateNormalizedContextualValue } from "./contextualAnswerInterpreter.js";

const NUMBER_WORDS = new Map([
  ["zero", 0], ["one", 1], ["two", 2], ["three", 3], ["four", 4],
  ["five", 5], ["six", 6], ["seven", 7], ["eight", 8], ["nine", 9], ["ten", 10],
  ["be", 2], ["tran", 3],
  ["શૂન્ય", 0], ["એક", 1], ["બે", 2], ["ત્રણ", 3], ["ચાર", 4],
  ["પાંચ", 5], ["છ", 6], ["સાત", 7], ["આઠ", 8], ["નવ", 9], ["દસ", 10],
]);

const QUESTION_CUES = new Set([
  "what", "when", "where", "which", "how", "is", "are", "do", "does", "did",
  "કેટલા", "કેટલી", "કેટલું", "કેટલો", "શું", "ક્યાં", "ક્યારે",
]);

const BOOLEAN_FIELDS = new Set([
  "blood", "walkingDifficulty", "atRest", "radiation", "suddenOnset", "fainting",
  "additionalSymptoms", "currentStatus",
]);

function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizedWords(value) {
  return normalizeClinicalText(value)
    .replace(/\|/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function questionLike(words) {
  return words.some((word) => QUESTION_CUES.has(word));
}

function removeQuestionClause(message, question) {
  const messageClauses = normalizeClinicalText(message).split("|").map((part) => part.trim()).filter(Boolean);
  const questionWords = new Set(normalizedWords(question));
  let detected = false;
  const residual = messageClauses.filter((clause) => {
    const words = normalizedWords(clause).filter(
      (word) => !["તમે", "પૂછ્યું", "you", "asked", "said"].includes(word)
    );
    if (!questionLike(words) || words.length < 2) return true;
    const overlap = words.filter((word) => questionWords.has(word)).length;
    const coverage = overlap / words.length;
    const questionCoverage = overlap / Math.max(questionWords.size, 1);
    const matches = overlap >= 2 && (coverage >= 0.8 || questionCoverage >= 0.8);
    if (matches) detected = true;
    return !matches;
  });
  return { detected, residualText: residual.join(" | ").trim() };
}

export function analyzeQuestionEcho({ patientMessage, conversation = [] }) {
  const originalText = clean(patientMessage);
  if (!originalText) {
    return { echoDetected: false, echoOnly: false, residualText: "", matchedQuestionKey: null };
  }

  for (let index = conversation.length - 1; index >= 0; index -= 1) {
    const message = conversation[index];
    if (message?.role !== "assistant" || !clean(message.content)) continue;
    const result = removeQuestionClause(originalText, message.content);
    if (result.detected) {
      return {
        echoDetected: true,
        echoOnly: !result.residualText,
        residualText: result.residualText,
        matchedQuestionKey: clean(message.questionKey) || null,
      };
    }
  }

  return { echoDetected: false, echoOnly: false, residualText: originalText, matchedQuestionKey: null };
}

function numberValue(token) {
  if (/^\d+$/.test(token)) return Number(token);
  return NUMBER_WORDS.get(token) ?? null;
}

function normalizedNumberText(text) {
  return normalizedWords(text).map((word) => {
    const value = numberValue(word);
    return value === null ? word : String(value);
  }).join(" ");
}

function validateDuration(value) {
  const normalized = normalizedNumberText(value);
  const range = normalized.match(/(?:^|\s)(\d+)(?:\s*-\s*|\s+)(\d+)\s*(days?|hours?|weeks?|months?)(?:\s|$)/i);
  if (range) {
    const min = Number(range[1]);
    const max = Number(range[2]);
    if (Number.isFinite(min) && Number.isFinite(max) && min >= 0 && max >= min) {
      return `${min}-${max} ${range[3].toLowerCase().replace(/s$/, "")}s`;
    }
  }
  const relative = [
    [/(?:^|\s)(?:ગઈકાલથી|ગઇકાલથી|yesterday)(?:\s|$)/, "since yesterday"],
    [/(?:^|\s)(?:આજથી|today)(?:\s|$)/, "since today"],
    [/(?:^|\s)(?:ગઈ રાતથી|ગઇ રાતથી|last night)(?:\s|$)/, "since last night"],
    [/(?:^|\s)(?:આ સવારથી|this morning)(?:\s|$)/, "since this morning"],
  ];
  for (const [pattern, canonical] of relative) {
    if (pattern.test(normalized)) return canonical;
  }
  const match = normalized.match(/(?:^|\s)(\d+)\s*(minutes?|hours?|days?|weeks?|months?|years?)(?:\s*(?:થી|for|since))?(?:\s|$)/i);
  if (!match) return null;
  const count = Number(match[1]);
  if (!Number.isFinite(count) || count < 0) return null;
  const singular = match[2].toLowerCase().replace(/s$/, "");
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

function validateSeverity(value) {
  const normalized = normalizeClinicalText(String(value));
  const words = normalizedWords(normalized);
  const matches = ["mild", "moderate", "severe"].filter((severity) => words.includes(severity));
  if (matches.length !== 1 || /\b(?:not|no|never|isnt|isn't|wasnt|wasn't|neither|but|however|than)\b/i.test(normalized)) return null;
  return matches[0];
}

function validateBoolean(value) {
  if (value === true || value === false) return value;
  const normalized = normalizeClinicalText(String(value)).replace(/\|/g, " ").trim();
  if (/^(?:yes|હા|હા છે|છે)$/.test(normalized)) return true;
  if (/^(?:not|no|નથી|નહિ|નહીં|ના)$/.test(normalized)) return false;
  return null;
}

function validateFrequency(value) {
  // Numeric answers remain authoritative and use the existing generic number normalization.
  const normalized = normalizedNumberText(value);
  if (/\b(?:minutes?|hours?|days?|weeks?|months?|years?)\b/i.test(normalized) &&
      !/\b(?:per|a|each|every)\s+day\b/i.test(normalized)) return null;
  if (/\b(?:not|no|never)\s+(?:once|twice|\d+)\b/i.test(normalized)) return null;
  if (/^\d+$/.test(normalized)) return Number(normalized);
  const match = normalized.match(/(?:^|\s)(\d+)\s*(?:વાર|વખત|times?|episodes?)(?:\s|$)/i);
  if (match) return Number(match[1]);
  const supported = new Map([["once", 1], ["twice", 2], ["એકવાર", 1], ["બે વાર", 2]]);
  for (const [phrase, count] of supported) {
    if (normalized.includes(phrase)) return count;
  }

  // Qualitative matching is deliberately field-local and runs on the original text,
  // before generic normalization can map words such as થોડી to severity vocabulary.
  const frequencyText = String(value)
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .toLowerCase()
    .replace(/[.,!?;:…।॥]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (frequencyText === "few" || frequencyText === "many") return frequencyText;

  const unit = "(?:વાર|વખત|var|vaar|vakhat|times?)";
  const few = new RegExp(`(?:^|\\s)(?:ઓછી|ઓછા|થોડી|એકાદ|ocha|ochha|ochi|thodi|ekad)\\s+${unit}(?:\\s|$)`, "iu");
  const many = new RegExp(`(?:^|\\s)(?:બહુ|ઘણી|ઘણા|bau|bahu|ghana|ghani)\\s+${unit}(?:\\s|$)`, "iu");
  const repeated = /(?:^|\s)(?:વારંવાર|વારં વાર|vaaramvaar|varamvar|vaaram vaar)(?:\s|$)/iu;
  if (few.test(frequencyText)) return "few";
  if (many.test(frequencyText) || repeated.test(frequencyText)) return "many";
  return null;
}

export function validateFieldAnswer({ field, patientText, modelValue = null }) {
  const candidates = [patientText, modelValue].filter((value, index, values) =>
    value !== null && value !== undefined && value !== "" && values.indexOf(value) === index
  );
  for (const candidate of candidates) {
    if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
      const structured = validateNormalizedContextualValue(field, candidate);
      if (structured.valid) return structured;
      continue;
    }
    const contextual = interpretContextualAnswer({
      questionKey: `symptom:context:${field}`,
      questionType: field,
      rawAnswer: candidate,
    });
    if (contextual.recognized) return { valid: true, value: contextual.value };
    let value = null;
    if (field === "duration") value = validateDuration(candidate);
    else if (field === "severity") value = validateSeverity(candidate);
    else if (field === "frequency") value = validateFrequency(candidate);
    else if (BOOLEAN_FIELDS.has(field)) value = validateBoolean(candidate);
    else if (field === "type") {
      const normalized = normalizeClinicalText(String(candidate));
      if (/\b(?:dry|સૂકી)\b/.test(normalized)) value = "dry";
      else if (/\b(?:productive|wet|mucus|phlegm|કફ)\b/.test(normalized)) value = "productive";
    } else if (typeof candidate === "string" && candidate.trim()) {
      value = candidate.trim();
    }
    if (value !== null) return { valid: true, value };
  }
  return { valid: false, value: null };
}

export function shouldClarifyUnresolvedAnswer({
  questionKey,
  conversation = [],
  answerAccepted = false,
}) {
  if (!questionKey || answerAccepted) return false;
  const priorAskCount = conversation.filter(
    (message) => message?.role === "assistant" && message?.questionKey === questionKey
  ).length;
  return priorAskCount === 1;
}

export function getPreviousQuestionTarget(conversation = []) {
  for (let index = conversation.length - 1; index >= 0; index -= 1) {
    const key = clean(conversation[index]?.questionKey);
    if (!key) continue;
    const parts = key.split(":");
    if (parts[0] === "symptom" && parts.length >= 3) {
      return { questionKey: key, symptomId: parts[1], field: parts.slice(2).join(":") };
    }
    if (key === "general:additionalSymptoms") {
      return { questionKey: key, symptomId: null, field: "additionalSymptoms" };
    }
    return { questionKey: key, symptomId: null, field: null };
  }
  return null;
}
