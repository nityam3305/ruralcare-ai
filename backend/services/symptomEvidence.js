import { normalizeClinicalText } from "../utils/textNormalizer.js";

const ORIGINS = new Set(["patient", "nurse", "system", "unknown"]);
const METHODS = new Set(["model", "deterministic", "manual", "unknown"]);

function cleanString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeConfidence(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  return Math.max(0, Math.min(numeric > 1 ? numeric / 100 : numeric, 1));
}

function stableHash(value) {
  let hash = 2166136261;
  for (const character of value) {
    hash ^= character.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function createAssertionId({
  messageId,
  symptomId,
  assertion,
  origin,
  extractionMethod,
  normalizedText,
}) {
  const cleanMessageId = cleanString(messageId);
  if (cleanMessageId) return `${cleanMessageId}:${symptomId}:${assertion}`;
  return `assertion-${stableHash([
    symptomId,
    assertion,
    origin,
    extractionMethod,
    normalizedText,
  ].join("|"))}`;
}

export function normalizeEvidence(evidence, context = {}) {
  const legacyText = typeof evidence === "string" ? cleanString(evidence) : "";
  const value = evidence && typeof evidence === "object" && !Array.isArray(evidence)
    ? evidence
    : {};
  const symptomId = cleanString(value.symptomId ?? context.symptomId);
  if (!symptomId) return null;
  const assertion = value.assertion === "denied"
    ? "denied"
    : value.assertion === "present"
      ? "present"
      : context.present === false ? "denied" : "present";
  const origin = ORIGINS.has(value.origin) ? value.origin : legacyText ? "unknown" : context.origin;
  const extractionMethod = METHODS.has(value.extractionMethod)
    ? value.extractionMethod
    : legacyText ? "unknown" : context.extractionMethod;
  const originalText = cleanString(value.originalText) || legacyText || cleanString(context.originalText);
  const normalizedText = cleanString(value.normalizedText) || normalizeClinicalText(originalText);
  const messageId = cleanString(value.messageId ?? context.messageId) || null;
  const normalized = {
    assertionId: cleanString(value.assertionId),
    symptomId,
    assertion,
    origin: ORIGINS.has(origin) ? origin : "unknown",
    extractionMethod: METHODS.has(extractionMethod) ? extractionMethod : "unknown",
    originalText,
    normalizedText,
    messageId,
    timestamp: value.timestamp ?? context.timestamp ?? null,
    confidence: normalizeConfidence(value.confidence ?? context.confidence),
  };
  normalized.assertionId ||= createAssertionId(normalized);
  return normalized;
}

export function createEvidence(context) {
  return normalizeEvidence({}, context);
}

function fillMissing(existing, incoming) {
  const result = { ...existing };
  for (const [key, value] of Object.entries(incoming)) {
    if ((result[key] === null || result[key] === "" || result[key] === undefined) && value !== null && value !== "") {
      result[key] = value;
    }
  }
  return result;
}

export function mergeAssertionHistory(existing = [], incoming = [], context = {}) {
  const merged = [];
  const indexes = new Map();
  for (const candidate of [...existing, ...incoming]) {
    const normalized = normalizeEvidence(candidate, context);
    if (!normalized) continue;
    const index = indexes.get(normalized.assertionId);
    if (index === undefined) {
      indexes.set(normalized.assertionId, merged.length);
      merged.push(normalized);
    } else {
      merged[index] = fillMissing(merged[index], normalized);
    }
  }
  return merged;
}

export function countCorrections(history = []) {
  let count = 0;
  let previous = null;
  for (const evidence of history) {
    if (previous && evidence.assertion !== previous) count += 1;
    previous = evidence.assertion;
  }
  return count;
}

export function applyEvidenceState(symptom, incomingEvidence = []) {
  const legacyHistory = Array.isArray(symptom.assertionHistory) ? symptom.assertionHistory : [];
  const legacyEvidence = legacyHistory.length === 0 && symptom.evidence
    ? [symptom.evidence]
    : [];
  const assertionHistory = mergeAssertionHistory(
    [...legacyHistory, ...legacyEvidence],
    Array.isArray(incomingEvidence) ? incomingEvidence : [incomingEvidence],
    { symptomId: symptom.id, present: symptom.present, confidence: symptom.confidence },
  );
  const evidence = assertionHistory.at(-1) ?? null;
  return {
    ...symptom,
    present: evidence ? evidence.assertion === "present" : symptom.present !== false,
    evidence: evidence ?? symptom.evidence ?? null,
    assertionHistory,
    correctionCount: countCorrections(assertionHistory),
  };
}
