import assert from "node:assert/strict";
import test from "node:test";
import { buildClinicalPrompt } from "./promptBuilder.js";
import { buildClinicalReasoningContext, CLINICAL_HISTORY_LIMITS, selectReasoningHistory } from "./clinicalHistoryContext.js";
import { normalizeAIResponse } from "./ollamaService.js";
import { validateClinicalResponse } from "./responseValidator.js";

function completed(index, overrides = {}) {
  return {
    workflowStatus: "completed", assessmentId: `past-${index}`,
    completedAt: `2026-01-${String(index + 1).padStart(2, "0")}T00:00:00.000Z`, finalPriority: "Low",
    symptoms: [{ id: "fever", name: "Fever", present: true }],
    vitals: { oxygen: 98 - index, temperature: 37 + index / 10 },
    doctorReview: { disposition: "Home Care", summary: "Reviewed" }, ...overrides,
  };
}

test("reasoning context separates current assessment from bounded completed history", () => {
  const context = buildClinicalReasoningContext({
    patient: { patientName: "Not sent", age: 40, language: "Gujarati" },
    vitals: { oxygen: 94, temperature: 38 }, symptoms: [{ id: "fever", name: "Fever", present: true }],
    triageResult: { priority: "Urgent", reasons: ["Current rule"], triggeredRules: [{ id: "CURRENT_RULE", reason: "Current" }] },
    patientHistory: { completedAssessments: [...Array(8)].map((_, index) => completed(index)) },
  });
  assert.equal(context.patientHistory.length, CLINICAL_HISTORY_LIMITS.assessments);
  assert.equal(context.patientHistory[0].assessmentId, "past-7");
  assert.equal(context.currentAssessment.deterministicTriage.priority, "Urgent");
  assert.equal(Object.hasOwn(context.currentAssessment.patient, "patientName"), false);
});

test("active history entries are excluded and empty or legacy history remains safe", () => {
  assert.deepEqual(selectReasoningHistory({ completedAssessments: [{ ...completed(1), workflowStatus: "active" }] }), []);
  assert.deepEqual(buildClinicalReasoningContext({}).patientHistory, []);
  assert.deepEqual(buildClinicalReasoningContext({ patientHistory: null }).historyComparison.repeatedSymptomIds, []);
});

test("simple comparisons are deterministic and introduce no medical thresholds", () => {
  const context = buildClinicalReasoningContext({
    vitals: { oxygen: 93, temperature: 38 }, symptoms: [{ id: "fever", present: true }, { id: "cough", present: true }],
    triageResult: { priority: "Urgent" }, patientHistory: { completedAssessments: [completed(1, { finalPriority: "Moderate", vitals: { oxygen: 97, temperature: 37 }, symptoms: [{ id: "fever", present: true }] })] },
  });
  assert.deepEqual(context.historyComparison.vitalComparisons.oxygen, { current: 93, previous: 97, difference: -4 });
  assert.deepEqual(context.historyComparison.repeatedSymptomIds, ["fever"]);
  assert.deepEqual(context.historyComparison.priority, { current: "Urgent", previous: "Moderate" });
});

test("clinical prompt labels current and past context and preserves deterministic authority instructions", () => {
  const prompt = buildClinicalPrompt(buildClinicalReasoningContext({ triageResult: { priority: "Low" } }));
  assert.match(prompt, /CURRENT ASSESSMENT/);
  assert.match(prompt, /PAST COMPLETED ASSESSMENTS/);
  assert.match(prompt, /Never change priority/);
  assert.match(prompt, /Never recommend medication/);
  assert.match(prompt, /Never diagnose|NOT diagnosing/);
});

test("normalization strips forbidden root fields and validator rejects malformed contracts", () => {
  const normalized = normalizeAIResponse({
    summary: "Recorded findings require review.", keyFindings: [], suggestedQuestions: [], historicalContext: [],
    relevantChangesFromPriorAssessments: [], clinicianAttentionPoints: [], diagnosis: "invented", medication: "invented", priority: "Critical",
  });
  assert.equal(Object.hasOwn(normalized, "diagnosis"), false);
  assert.equal(Object.hasOwn(normalized, "medication"), false);
  assert.equal(Object.hasOwn(normalized, "priority"), false);
  assert.equal(validateClinicalResponse(normalized, {}).valid, true);
  assert.equal(validateClinicalResponse({ ...normalized, historicalContext: ["A prior completed assessment recorded low oxygen."] }, { vitals: { oxygen: 98 } }).valid, true);
  assert.equal(validateClinicalResponse(normalizeAIResponse([]), {}).valid, false);
  assert.equal(validateClinicalResponse({ ...normalized, treatment: "take medicine" }, {}).valid, false);
});
