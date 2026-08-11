const MAX_HISTORY_ASSESSMENTS = 5;
const MAX_TEXT_LENGTH = 240;
const MAX_SYMPTOMS = 8;
const VITAL_FIELDS = ["temperature", "heartRate", "systolic", "diastolic", "oxygen", "respiratoryRate"];

function clean(value, limit = MAX_TEXT_LENGTH) {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

function numberOrNull(value) {
  const number = Number(value);
  return value !== "" && value !== null && value !== undefined && Number.isFinite(number) ? number : null;
}

function boundedVitals(vitals) {
  return Object.fromEntries(VITAL_FIELDS.map((field) => [field, numberOrNull(vitals?.[field])]));
}

function boundedSymptoms(symptoms) {
  return (Array.isArray(symptoms) ? symptoms : []).filter((item) => item && typeof item === "object")
    .slice(0, MAX_SYMPTOMS).map((item) => ({
      id: clean(item.id, 64), name: clean(item.name, 100), present: item.present !== false,
      duration: clean(item.duration, 80) || null, severity: clean(item.severity, 40) || null,
      confidence: numberOrNull(item.confidence), source: clean(item.source, 80) || null,
      evidenceText: clean(item?.evidence?.originalText || item?.evidenceText || (typeof item?.evidence === "string" ? item.evidence : ""), MAX_TEXT_LENGTH) || null,
    }));
}

function isCompletedHistory(item) {
  return item?.workflowStatus === "completed" || item?.reviewStatus === "completed" || item?.doctorReview?.reviewStatus === "completed";
}

export function selectReasoningHistory(patientHistory) {
  return (Array.isArray(patientHistory?.completedAssessments) ? patientHistory.completedAssessments : [])
    .filter(isCompletedHistory)
    .sort((a, b) => new Date(b.completedAt || 0).getTime() - new Date(a.completedAt || 0).getTime())
    .slice(0, MAX_HISTORY_ASSESSMENTS)
    .map((item) => ({
      assessmentId: clean(item.assessmentId, 128), completedAt: clean(item.completedAt, 40) || null,
      finalPriority: clean(item.finalPriority, 40) || null,
      symptoms: boundedSymptoms(item.symptoms), vitals: boundedVitals(item.vitals),
      doctorDisposition: clean(item.doctorReview?.disposition, 120) || null,
      doctorReviewSummary: clean(item.doctorReview?.summary, MAX_TEXT_LENGTH) || null,
    }));
}

export function buildHistoryComparison(currentAssessment, history) {
  const latest = history[0] || null;
  const currentVitals = boundedVitals(currentAssessment?.vitals);
  const priorVitals = latest?.vitals || boundedVitals({});
  const vitalComparisons = {};
  for (const field of ["oxygen", "temperature"]) {
    const current = currentVitals[field];
    const previous = priorVitals[field];
    vitalComparisons[field] = {
      current, previous,
      difference: current !== null && previous !== null ? Number((current - previous).toFixed(2)) : null,
    };
  }
  const currentIds = new Set(boundedSymptoms(currentAssessment?.symptoms).filter((item) => item.present).map((item) => item.id).filter(Boolean));
  const previousIds = new Set((latest?.symptoms || []).filter((item) => item.present).map((item) => item.id).filter(Boolean));
  return {
    priorAssessmentCount: history.length,
    latestCompletedAssessmentId: latest?.assessmentId || null,
    priority: { current: clean(currentAssessment?.triageResult?.priority, 40) || null, previous: latest?.finalPriority || null },
    repeatedSymptomIds: [...currentIds].filter((id) => previousIds.has(id)).slice(0, MAX_SYMPTOMS),
    vitalComparisons,
  };
}

export function buildClinicalReasoningContext(assessment = {}) {
  const currentAssessment = {
    patient: {
      age: numberOrNull(assessment?.patient?.age), gender: clean(assessment?.patient?.gender, 40) || null,
      language: clean(assessment?.patient?.language, 50) || null,
    },
    vitals: boundedVitals(assessment.vitals),
    symptoms: boundedSymptoms(assessment.symptoms),
    unmappedFindings: (Array.isArray(assessment.unmappedFindings) ? assessment.unmappedFindings : []).slice(0, 8)
      .map((item) => clean(item?.originalText || item?.evidenceText || item, MAX_TEXT_LENGTH)).filter(Boolean),
    deterministicTriage: {
      priority: clean(assessment?.triageResult?.priority, 40) || null,
      reasons: (Array.isArray(assessment?.triageResult?.reasons) ? assessment.triageResult.reasons : []).slice(0, 12).map((item) => clean(item)).filter(Boolean),
      triggeredRules: (Array.isArray(assessment?.triageResult?.triggeredRules) ? assessment.triageResult.triggeredRules : []).slice(0, 12)
        .map((rule) => ({ id: clean(rule?.id, 100), reason: clean(rule?.reason) })).filter((rule) => rule.id),
    },
  };
  const patientHistory = selectReasoningHistory(assessment.patientHistory);
  return { currentAssessment, patientHistory, historyComparison: buildHistoryComparison({ ...assessment, triageResult: assessment.triageResult }, patientHistory) };
}

export const CLINICAL_HISTORY_LIMITS = Object.freeze({ assessments: MAX_HISTORY_ASSESSMENTS, symptomsPerAssessment: MAX_SYMPTOMS, textLength: MAX_TEXT_LENGTH });
