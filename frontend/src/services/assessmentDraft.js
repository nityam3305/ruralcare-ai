const SCHEMA_VERSION = 1;
const PREFIX = "ruralcare:assessment-draft:v1";

function clean(value, limit = 128) {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

export function createDraftId(cryptoApi = globalThis.crypto) {
  return cryptoApi?.randomUUID?.() || `draft-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function draftStorageKey(user) {
  const hospitalId = clean(user?.hospitalId);
  const userId = clean(user?.staffId);
  return hospitalId && userId ? `${PREFIX}:${encodeURIComponent(hospitalId)}:${encodeURIComponent(userId)}` : "";
}

function safeAssessment(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return {
    patient: value.patient && typeof value.patient === "object" ? value.patient : {},
    vitals: value.vitals && typeof value.vitals === "object" ? value.vitals : {},
    committedVitals: value.committedVitals && typeof value.committedVitals === "object" ? value.committedVitals : null,
    symptoms: Array.isArray(value.symptoms) ? value.symptoms : [],
    unmappedFindings: Array.isArray(value.unmappedFindings) ? value.unmappedFindings : [],
    conversation: Array.isArray(value.conversation) ? value.conversation : [],
    conversationMetadata: value.conversationMetadata && typeof value.conversationMetadata === "object" ? value.conversationMetadata : null,
    conversationState: value.conversationState && typeof value.conversationState === "object" && value.conversationState.schemaVersion === 1 ? value.conversationState : null,
    provisionalWarnings: Array.isArray(value.provisionalWarnings) ? value.provisionalWarnings : [],
    emergencyInterruption: value.emergencyInterruption === true,
    immediateSafety: value.immediateSafety && typeof value.immediateSafety === "object" ? value.immediateSafety : null,
    emergencyHandoff: value.emergencyHandoff && typeof value.emergencyHandoff === "object" ? value.emergencyHandoff : null,
    initialComplaintContext: value.initialComplaintContext && typeof value.initialComplaintContext === "object" ? value.initialComplaintContext : null,
    draftId: clean(value.draftId), idempotencyKey: clean(value.idempotencyKey),
  };
}

export function saveAssessmentDraft(user, { draftId, step, assessment }, storage = globalThis.localStorage) {
  const key = draftStorageKey(user);
  const cleanDraftId = clean(draftId);
  const safe = safeAssessment(assessment);
  if (!key || !cleanDraftId || !safe || !storage?.setItem) return false;
  try {
    storage.setItem(key, JSON.stringify({
      schemaVersion: SCHEMA_VERSION, hospitalId: clean(user.hospitalId), userId: clean(user.staffId),
      draftId: cleanDraftId, updatedAt: new Date().toISOString(), step: clean(step, 40) || "clinical-assessment",
      assessment: { ...safe, draftId: cleanDraftId, idempotencyKey: cleanDraftId },
    }));
    return true;
  } catch { return false; }
}

export function loadAssessmentDraft(user, storage = globalThis.localStorage) {
  const key = draftStorageKey(user);
  if (!key || !storage?.getItem) return null;
  try {
    const parsed = JSON.parse(storage.getItem(key) || "null");
    if (parsed?.schemaVersion !== SCHEMA_VERSION || parsed.hospitalId !== clean(user.hospitalId) || parsed.userId !== clean(user.staffId) ||
        !clean(parsed.draftId) || !Date.parse(parsed.updatedAt) || !parsed.assessment) return null;
    const assessment = safeAssessment(parsed.assessment);
    return assessment ? { ...parsed, assessment } : null;
  } catch { return null; }
}

export function clearAssessmentDraft(user, draftId, storage = globalThis.localStorage) {
  const existing = loadAssessmentDraft(user, storage);
  if (!existing || existing.draftId !== clean(draftId)) return false;
  try { storage.removeItem(draftStorageKey(user)); return true; } catch { return false; }
}

export const ASSESSMENT_DRAFT_SCHEMA_VERSION = SCHEMA_VERSION;
