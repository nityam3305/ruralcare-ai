function cleanString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalizeConfidence(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0.7;
  return Math.min(1, Math.max(0, numeric > 1 ? numeric / 100 : numeric));
}

function stableHash(value) {
  let hash = 2166136261;
  for (const character of value) {
    hash ^= character.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function normalizeEvidence(evidence, context) {
  const legacyText = typeof evidence === "string" ? cleanString(evidence) : "";
  const value = isObject(evidence) ? evidence : {};
  const assertion = value.assertion === "denied"
    ? "denied"
    : value.assertion === "present"
      ? "present"
      : context.present === false ? "denied" : "present";
  const origin = ["patient", "nurse", "system", "unknown"].includes(value.origin)
    ? value.origin
    : legacyText ? "unknown" : context.origin || "unknown";
  const extractionMethod = ["model", "deterministic", "manual", "unknown"].includes(value.extractionMethod)
    ? value.extractionMethod
    : legacyText ? "unknown" : context.extractionMethod || "unknown";
  const originalText = cleanString(value.originalText) || legacyText || cleanString(context.originalText);
  const normalizedText = cleanString(value.normalizedText) || originalText.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
  const messageId = cleanString(value.messageId ?? context.messageId) || null;
  const assertionId = cleanString(value.assertionId) || (messageId
    ? `${messageId}:${context.symptomId}:${assertion}`
    : `assertion-${stableHash([context.symptomId, assertion, origin, extractionMethod, normalizedText].join("|"))}`);
  return {
    assertionId,
    symptomId: cleanString(value.symptomId) || context.symptomId,
    assertion,
    origin,
    extractionMethod,
    originalText,
    normalizedText,
    messageId,
    timestamp: value.timestamp ?? context.timestamp ?? null,
    confidence: value.confidence == null ? context.confidence ?? null : normalizeConfidence(value.confidence),
  };
}

function mergeHistories(existing = [], incoming = [], context) {
  const result = [];
  const indexes = new Map();
  for (const candidate of [...existing, ...incoming]) {
    const evidence = normalizeEvidence(candidate, context);
    const index = indexes.get(evidence.assertionId);
    if (index === undefined) {
      indexes.set(evidence.assertionId, result.length);
      result.push(evidence);
      continue;
    }
    for (const [key, value] of Object.entries(evidence)) {
      if ((result[index][key] == null || result[index][key] === "") && value != null && value !== "") {
        result[index][key] = value;
      }
    }
  }
  return result;
}

function correctionCount(history) {
  let count = 0;
  let previous = null;
  for (const evidence of history) {
    if (previous && previous !== evidence.assertion) count += 1;
    previous = evidence.assertion;
  }
  return count;
}

export function normalizeSymptom(symptom, fallbackEvidence = "") {
  if (!isObject(symptom)) return null;
  const id = cleanString(symptom.id);
  if (!id) return null;

  const confidence = normalizeConfidence(symptom.confidence);
  const context = { symptomId: id, present: symptom.present, confidence };
  const existingHistory = Array.isArray(symptom.assertionHistory) ? symptom.assertionHistory : [];
  const legacyEvidence = existingHistory.length === 0 && (symptom.evidence || fallbackEvidence)
    ? [symptom.evidence || fallbackEvidence]
    : [];
  const assertionHistory = mergeHistories(existingHistory, legacyEvidence, context);
  const evidence = assertionHistory.at(-1) ?? null;
  return {
    ...symptom,
    id,
    name: cleanString(symptom.name) || id,
    present: evidence ? evidence.assertion === "present" : symptom.present !== false,
    duration: symptom.duration ?? null,
    severity: symptom.severity ?? null,
    confidence,
    attributes: isObject(symptom.attributes) ? { ...symptom.attributes } : {},
    evidence,
    assertionHistory,
    correctionCount: correctionCount(assertionHistory),
    displayStatus: symptom.displayStatus === "needs-verification"
      ? "needs-verification"
      : "confirmed",
  };
}

export function mergeStructuredSymptoms(previous = [], incoming = [], fallbackEvidence = "") {
  const byId = new Map();
  for (const symptom of previous) {
    const normalized = normalizeSymptom(symptom);
    if (normalized) byId.set(normalized.id, normalized);
  }

  for (const symptom of incoming) {
    if (!isObject(symptom)) continue;
    const symptomId = cleanString(symptom.id);
    if (!symptomId) continue;
    const existing = byId.get(symptomId);
    const normalized = normalizeSymptom(symptom, fallbackEvidence);
    if (!normalized) continue;
    const assertionHistory = mergeHistories(
      existing?.assertionHistory || [],
      normalized.assertionHistory || [],
      { symptomId: normalized.id, present: normalized.present, confidence: normalized.confidence },
    );
    byId.set(normalized.id, normalizeSymptom({
      ...existing,
      ...normalized,
      duration: symptom.duration ?? existing?.duration ?? null,
      severity: symptom.severity ?? existing?.severity ?? null,
      onset: symptom.onset ?? existing?.onset ?? null,
      progression: symptom.progression ?? existing?.progression ?? null,
      attributes: {
        ...(isObject(existing?.attributes) ? existing.attributes : {}),
        ...(isObject(symptom.attributes) ? symptom.attributes : {}),
      },
      evidence: null,
      assertionHistory,
      displayStatus: existing?.displayStatus ?? normalized.displayStatus,
    }));
  }
  return Array.from(byId.values());
}

export function formatSymptomsForAssessment(symptoms = []) {
  return symptoms.map((symptom) => normalizeSymptom(symptom)).filter(Boolean);
}

export function getEvidenceText(symptom) {
  if (typeof symptom?.evidence === "string") return symptom.evidence;
  return cleanString(symptom?.evidence?.originalText);
}

export function createNurseSymptom({ name, symptomId, messageId, timestamp }) {
  const evidence = {
    assertionId: `${messageId}:${symptomId}:present`,
    symptomId,
    assertion: "present",
    origin: "nurse",
    extractionMethod: "manual",
    originalText: name,
    normalizedText: name.normalize("NFKC").toLowerCase(),
    messageId,
    timestamp,
    confidence: 1,
  };
  return {
    id: symptomId,
    name,
    present: true,
    duration: null,
    severity: null,
    confidence: 1,
    attributes: {},
    source: "nurse",
    assertionHistory: [evidence],
    correctionCount: 0,
    displayStatus: "confirmed",
    evidence,
  };
}
