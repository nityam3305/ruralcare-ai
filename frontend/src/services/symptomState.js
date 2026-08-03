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

export function normalizeSymptom(symptom, fallbackEvidence = "") {
  if (!isObject(symptom)) return null;
  const id = cleanString(symptom.id);
  if (!id) return null;

  return {
    ...symptom,
    id,
    name: cleanString(symptom.name) || id,
    present: symptom.present !== false,
    duration: symptom.duration ?? null,
    severity: symptom.severity ?? null,
    confidence: normalizeConfidence(symptom.confidence),
    attributes: isObject(symptom.attributes) ? { ...symptom.attributes } : {},
    evidence: cleanString(symptom.evidence) || cleanString(fallbackEvidence),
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
    const normalized = normalizeSymptom(symptom, fallbackEvidence);
    if (!normalized) continue;
    const existing = byId.get(normalized.id);
    byId.set(normalized.id, {
      ...existing,
      ...normalized,
      displayStatus: existing?.displayStatus ?? normalized.displayStatus,
    });
  }
  return Array.from(byId.values());
}

export function formatSymptomsForAssessment(symptoms = []) {
  return symptoms.map((symptom) => normalizeSymptom(symptom)).filter(Boolean);
}
