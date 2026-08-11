const PROFESSIONAL_ASSESSMENT_INSTRUCTION =
  "Immediate assessment by a qualified healthcare professional is required. This is not a diagnosis.";

export function createImmediateSafetyProjection(criticalRules = []) {
  const rules = Array.isArray(criticalRules) ? criticalRules.map((rule) => ({ ...rule })) : [];
  return {
    active: rules.length > 0,
    priority: rules.length > 0 ? "Critical" : null,
    primaryRule: rules[0] || null,
    rules,
    instruction: rules.length > 0 ? PROFESSIONAL_ASSESSMENT_INSTRUCTION : null,
    diagnosticClaim: false,
  };
}

export function createEmergencyHandoffPayload({
  patient, vitals, symptoms, conversation, unmappedFindings,
  conversationMetadata, criticalRules,
}) {
  const immediateSafety = createImmediateSafetyProjection(criticalRules);
  return {
    emergencyInterruption: true,
    safetyInterrupted: true,
    interruptionReason: "critical_safety_trigger",
    immediateSafety,
    patient,
    vitals: { ...(vitals || {}) },
    symptoms: Array.isArray(symptoms) ? symptoms : [],
    conversation: Array.isArray(conversation) ? conversation : [],
    unmappedFindings: Array.isArray(unmappedFindings) ? unmappedFindings : [],
    conversationMetadata: { ...(conversationMetadata || {}), complete: false, safetyInterrupted: true },
  };
}

export function createClinicalSubmissionPayload(assessmentData = {}) {
  const emergencyRequested = assessmentData.emergencyInterruption === true || assessmentData.immediateSafety?.active === true;
  return {
    emergencyInterruption: emergencyRequested,
    safetyInterrupted: assessmentData.safetyInterrupted === true,
    interruptionReason: assessmentData.interruptionReason || null,
    immediateSafety: assessmentData.immediateSafety || null,
    patient: assessmentData.patient || {},
    vitals: { ...(assessmentData.vitals || {}) },
    symptoms: Array.isArray(assessmentData.symptoms) ? assessmentData.symptoms : [],
    conversation: Array.isArray(assessmentData.conversation) ? assessmentData.conversation : [],
    unmappedFindings: Array.isArray(assessmentData.unmappedFindings) ? assessmentData.unmappedFindings : [],
    conversationMetadata: assessmentData.conversationMetadata || null,
    triageResult: assessmentData.triageResult || null,
  };
}

export function isConfirmedEmergencyResponse(data) {
  return data?.emergencyInterruption === true &&
    data?.triageResult?.priority === "Critical" &&
    Array.isArray(data.triageResult.triggeredRules) &&
    data.triageResult.triggeredRules.length > 0;
}

export function unresolvedEmergencyResult() {
  return {
    priority: "Emergency confirmation pending",
    emergencyUnconfirmed: true,
    reasons: [
      "Critical safety interruption remains active.",
      "Emergency handoff could not be recorded; immediate professional assessment is still required.",
    ],
    triggeredRules: [],
  };
}
