import assert from "node:assert/strict";
import test from "node:test";
import {
  createClinicalSubmissionPayload, createEmergencyHandoffPayload,
  createRequiredHandoff, initiateEmergencyHandoff, isConfirmedEmergencyResponse, unresolvedEmergencyResult,
} from "./emergencyHandoff.js";

const rule = { id: "CRITICAL_LOW_OXYGEN", title: "Critically low oxygen saturation", observedValue: 89, unit: "%", operator: "<", threshold: 90 };

test("Clinical Assessment emergency navigation preserves partial vitals and safety metadata", () => {
  const payload = createEmergencyHandoffPayload({
    patient: { patientName: "Test" }, vitals: { oxygen: "89", temperature: "" },
    symptoms: [], conversation: [{ role: "patient", originalText: "evidence" }],
    unmappedFindings: [{ originalText: "review" }], criticalRules: [rule],
    conversationMetadata: { messageCount: 1 },
  });
  assert.equal(payload.emergencyInterruption, true);
  assert.equal(payload.vitals.oxygen, "89");
  assert.deepEqual(payload.immediateSafety.primaryRule, rule);
  assert.equal(payload.conversation[0].originalText, "evidence");
});

test("handoff status is local-first, bounded and cannot double-initiate", () => {
  const required = createRequiredHandoff({ criticalRules: [rule, rule], now: () => "2026-01-01T00:00:00.000Z" });
  assert.deepEqual(required.reasonCodes, ["CRITICAL_LOW_OXYGEN"]);
  const initiated = initiateEmergencyHandoff(required, { user: { staffId: "nurse-a", role: "nurse" }, destinationType: "doctor", notes: " Contact clinician ", now: () => "2026-01-01T00:01:00.000Z" });
  assert.equal(initiated.status, "initiated"); assert.equal(initiated.persistenceStatus, "local_pending");
  assert.equal(initiated.initiatedBy.userId, "nurse-a"); assert.equal(initiated.notes, "Contact clinician");
  assert.equal(initiateEmergencyHandoff(initiated, { now: () => "later" }), initiated);
});

test("Triage Result submits the exact emergency fields without routine reconstruction", () => {
  const navigation = createEmergencyHandoffPayload({ vitals: { oxygen: "89" }, criticalRules: [rule] });
  const request = createClinicalSubmissionPayload(navigation);
  assert.equal(request.emergencyInterruption, true);
  assert.deepEqual(request.vitals, { oxygen: "89" });
  assert.equal(request.immediateSafety.rules[0].id, "CRITICAL_LOW_OXYGEN");
});

test("emergency confirmation and failure display never infer Routine", () => {
  assert.equal(isConfirmedEmergencyResponse({ emergencyInterruption: true, triageResult: { priority: "Critical", triggeredRules: [rule] } }), true);
  assert.equal(isConfirmedEmergencyResponse({ emergencyInterruption: true, triageResult: { priority: "Routine", triggeredRules: [] } }), false);
  assert.equal(unresolvedEmergencyResult().priority.includes("Routine"), false);
  assert.deepEqual(unresolvedEmergencyResult().reasons, [
    "Critical safety interruption remains active.",
    "Emergency handoff could not be recorded; immediate professional assessment is still required.",
  ]);
});
