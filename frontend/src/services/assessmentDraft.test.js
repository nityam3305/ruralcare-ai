import assert from "node:assert/strict";
import test from "node:test";
import { clearAssessmentDraft, draftStorageKey, loadAssessmentDraft, saveAssessmentDraft } from "./assessmentDraft.js";

function memoryStorage() {
  const data = new Map();
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: (key) => data.delete(key), data };
}
const nurseA = { hospitalId: "hospital-a", staffId: "nurse-a" };

test("drafts save and restore only within hospital and staff scope", () => {
  const storage = memoryStorage();
  assert.equal(saveAssessmentDraft(nurseA, { draftId: "draft-12345678", step: "verification", assessment: { patient: { patientName: "A" }, vitals: { oxygen: 98 } } }, storage), true);
  assert.equal(loadAssessmentDraft(nurseA, storage).assessment.patient.patientName, "A");
  assert.equal(loadAssessmentDraft({ hospitalId: "hospital-b", staffId: "nurse-a" }, storage), null);
  assert.equal(loadAssessmentDraft({ hospitalId: "hospital-a", staffId: "nurse-b" }, storage), null);
  assert.notEqual(draftStorageKey(nurseA), draftStorageKey({ hospitalId: "hospital-b", staffId: "nurse-a" }));
});

test("offline drafts retain emergency handoff status without audio payloads", () => {
  const storage = memoryStorage();
  const assessment = { emergencyHandoff: { status: "initiated", reasonCodes: ["CRITICAL_LOW_OXYGEN"], persistenceStatus: "local_pending" }, audio: new Blob(["private"]) };
  assert.equal(saveAssessmentDraft(nurseA, { draftId: "emergency-draft-12345678", step: "triage-result", assessment }, storage), true);
  const restored = loadAssessmentDraft(nurseA, storage).assessment;
  assert.equal(restored.emergencyHandoff.status, "initiated");
  assert.equal(Object.hasOwn(restored, "audio"), false);
});

test("drafts retain raw initial complaint and provisional findings", () => {
  const storage = memoryStorage();
  const initialComplaintContext = { source: "initial-complaint", originalText: "  mane fever che bau time thi  ", language: "Gujarati", verified: false, findings: [{ id: "fever", duration: null, verified: false }] };
  saveAssessmentDraft(nurseA, { draftId: "complaint-draft-12345678", step: "clinical-assessment", assessment: { initialComplaintContext } }, storage);
  const restored = loadAssessmentDraft(nurseA, storage).assessment.initialComplaintContext;
  assert.equal(restored.originalText, "  mane fever che bau time thi  ");
  assert.equal(restored.findings[0].duration, null); assert.equal(restored.findings[0].verified, false);
});

test("drafts preserve valid conversation state and ignore corrupt state additively", () => {
  const storage = memoryStorage(); const conversationState = { schemaVersion: 1, symptoms: { fever: { present: true } }, unresolvedQuestions: [], resolvedQuestions: [], lastQuestion: null };
  saveAssessmentDraft(nurseA, { draftId: "state-draft-12345678", step: "clinical-assessment", assessment: { conversationState } }, storage);
  assert.equal(loadAssessmentDraft(nurseA, storage).assessment.conversationState.symptoms.fever.present, true);
  saveAssessmentDraft(nurseA, { draftId: "state-draft-87654321", step: "clinical-assessment", assessment: { conversationState: { schemaVersion: 99, symptoms: { fever: {} } } } }, storage);
  assert.equal(loadAssessmentDraft(nurseA, storage).assessment.conversationState, null);
});

test("corrupt and invalid drafts are ignored safely", () => {
  const storage = memoryStorage();
  storage.setItem(draftStorageKey(nurseA), "not-json");
  assert.equal(loadAssessmentDraft(nurseA, storage), null);
  storage.setItem(draftStorageKey(nurseA), JSON.stringify({ schemaVersion: 99 }));
  assert.equal(loadAssessmentDraft(nurseA, storage), null);
});

test("draft clears only for the confirmed matching draft id", () => {
  const storage = memoryStorage();
  saveAssessmentDraft(nurseA, { draftId: "draft-12345678", step: "triage-result", assessment: {} }, storage);
  assert.equal(clearAssessmentDraft(nurseA, "different-draft", storage), false);
  assert.ok(loadAssessmentDraft(nurseA, storage));
  assert.equal(clearAssessmentDraft(nurseA, "draft-12345678", storage), true);
  assert.equal(loadAssessmentDraft(nurseA, storage), null);
});
