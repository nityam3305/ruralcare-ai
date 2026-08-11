import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "ruralcare-auth-http-"));
const assessmentFile = path.join(temporaryDirectory, "assessments.json");
const originalRecord = {
  assessmentId: "assessment-a", hospitalId: "hospital-a", createdByStaffId: "nurse-a",
  patient: { patientName: "Test Patient", age: 30, gender: "female", language: "Gujarati" },
  vitals: { temperature: 37, heartRate: 80, systolic: 120, diastolic: 80, oxygen: 98, respiratoryRate: 18 },
  symptoms: [{ id: "fever", name: "fever", present: true, confidence: "reported", evidence: { originalText: "fixture evidence", source: "test" }, assertionHistory: [{ originalText: "fixture evidence", source: "test" }] }],
  conversation: [{ role: "patient", originalText: "fixture conversation" }],
  unmappedFindings: [{ originalText: "fixture review finding", reviewOnly: true }],
  triageResult: { priority: "Low", reasons: ["Test"], triggeredRules: [{ id: "TEST_RULE", reason: "Test" }] },
  preservedField: { exact: true }, createdAt: "2026-01-01T00:00:00.000Z",
};
await fs.writeFile(assessmentFile, JSON.stringify([
  originalRecord,
  { ...originalRecord, assessmentId: "assessment-b", hospitalId: "hospital-b", patient: { ...originalRecord.patient, patientName: "Other Hospital" } },
  { ...originalRecord, assessmentId: "legacy", hospitalId: undefined },
]), "utf8");

process.env.RURALCARE_DISABLE_SERVER_LISTEN = "true";
process.env.RURALCARE_ASSESSMENT_DATA_FILE = assessmentFile;
process.env.RURALCARE_LEGACY_ASSESSMENT_HOSPITAL_ID = "hospital-a";
process.env.GROQ_API_KEY = "";
process.env.OLLAMA_URL = "http://127.0.0.1:1";
const TEST_PASSWORD = ["test", "password"].join("-");
process.env.RURALCARE_AUTH_SECRET = "x".repeat(32);
process.env.RURALCARE_AUTH_USERS_JSON = JSON.stringify([
  { username: "nurse-a", displayName: "Nurse A", role: "nurse", hospitalId: "hospital-a", staffId: "nurse-a", password: TEST_PASSWORD },
  { username: "doctor-a", displayName: "Doctor A", role: "doctor", hospitalId: "hospital-a", staffId: "doctor-a", password: TEST_PASSWORD },
  { username: "admin-a", displayName: "Admin A", role: "hospital_admin", hospitalId: "hospital-a", staffId: "admin-a", password: TEST_PASSWORD },
  { username: "doctor-b", displayName: "Doctor B", role: "doctor", hospitalId: "hospital-b", staffId: "doctor-b", password: TEST_PASSWORD },
]);
const { app } = await import("./server.js");
const { issueAccessToken } = await import("./services/authService.js");
const { generateDevelopmentInterpreterTurn } = await import("./services/conversationService.js");

let server;
let baseUrl;
const tokens = {};

async function request(route, { token, method = "GET", body } = {}) {
  return fetch(`${baseUrl}${route}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function login(username) {
  const response = await request("/api/auth/login", { method: "POST", body: { username, password: TEST_PASSWORD } });
  assert.equal(response.status, 200);
  return (await response.json()).token;
}

test.before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  for (const identity of ["nurse-a", "doctor-a", "admin-a", "doctor-b"]) tokens[identity] = await login(identity);
});

test.after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await fs.rm(temporaryDirectory, { recursive: true, force: true });
});

test("HTTP authentication rejects missing, malformed, tampered and expired tokens", async () => {
  assert.equal((await request("/api/queue")).status, 401);
  assert.equal((await request("/api/queue", { token: "malformed" })).status, 401);
  assert.equal((await request("/api/queue", { token: `${tokens["nurse-a"]}x` })).status, 401);
  const expired = issueAccessToken({ username: "nurse-a", displayName: "Nurse A", role: "nurse", hospitalId: "hospital-a", staffId: "nurse-a" }, { now: 0 });
  assert.equal((await request("/api/queue", { token: expired })).status, 401);
});

test("invalid usernames and passwords return the same generic login response", async () => {
  const missingUser = await request("/api/auth/login", { method: "POST", body: { username: "absent", password: "wrong" } });
  const wrongPassword = await request("/api/auth/login", { method: "POST", body: { username: "nurse-a", password: "wrong" } });
  assert.equal(missingUser.status, 401);
  assert.equal(wrongPassword.status, 401);
  assert.equal((await missingUser.json()).error, (await wrongPassword.json()).error);
});

test("login and me expose only the safe public identity projection for every role", async () => {
  for (const [username, displayName, role] of [
    ["nurse-a", "Nurse A", "nurse"],
    ["doctor-a", "Doctor A", "doctor"],
    ["admin-a", "Admin A", "hospital_admin"],
  ]) {
    const loginResponse = await request("/api/auth/login", { method: "POST", body: { username, password: TEST_PASSWORD, displayName: "Self Claimed Name" } });
    assert.equal(loginResponse.status, 200);
    const loginBody = await loginResponse.json();
    assert.deepEqual(Object.keys(loginBody.user).sort(), ["displayName", "hospitalId", "role", "staffId", "username"]);
    assert.equal(loginBody.user.displayName, displayName);
    assert.equal(loginBody.user.role, role);
    const meResponse = await request("/api/auth/me", { token: loginBody.token });
    assert.equal(meResponse.status, 200);
    const meBody = await meResponse.json();
    assert.deepEqual(meBody.user, loginBody.user);
    const serializedIdentities = JSON.stringify({ login: loginBody.user, me: meBody.user });
    assert.doesNotMatch(serializedIdentities, /password|hash|token|Self Claimed Name/i);
  }
});

test("role matrix permits reads and explicitly denies cross-role clinical mutations", async () => {
  for (const identity of ["nurse-a", "doctor-a", "admin-a"]) {
    assert.equal((await request("/api/queue", { token: tokens[identity] })).status, 200);
    assert.equal((await request("/api/assessments/assessment-a", { token: tokens[identity] })).status, 200);
    assert.equal((await request("/api/statistics", { token: tokens[identity] })).status, 200);
  }
  for (const identity of ["doctor-a", "admin-a"]) {
    assert.equal((await request("/api/conversation/turn", { token: tokens[identity], method: "POST", body: {} })).status, 403);
    assert.equal((await request("/api/clinical-reasoning", { token: tokens[identity], method: "POST", body: {} })).status, 403);
  }
  for (const identity of ["nurse-a", "admin-a"]) {
    assert.equal((await request("/api/doctor-review", { token: tokens[identity], method: "POST", body: {} })).status, 403);
  }
});

test("nurse can create a conversation turn and owned clinical assessment", async () => {
  const conversation = await request("/api/conversation/turn", { token: tokens["nurse-a"], method: "POST", body: { patient: { language: "Gujarati" }, patientMessage: "મને તાવ છે", conversation: [], existingSymptoms: [] } });
  assert.equal(conversation.status, 200);
  const clinical = await request("/api/clinical-reasoning", { token: tokens["nurse-a"], method: "POST", body: {
    hospitalId: "hospital-b", createdByStaffId: "forged", patient: originalRecord.patient, vitals: originalRecord.vitals, symptoms: originalRecord.symptoms,
  } });
  assert.equal(clinical.status, 200);
  const result = await clinical.json();
  const persisted = await (await request(`/api/assessments/${result.assessmentId}`, { token: tokens["nurse-a"] })).json();
  assert.equal(persisted.assessment.hospitalId, "hospital-a");
  assert.equal(persisted.assessment.createdByStaffId, "nurse-a");
});

test("critical emergency handoff permits partial nurse submission, skips AI, and enters hospital queue", async () => {
  const response = await request("/api/clinical-reasoning", { token: tokens["nurse-a"], method: "POST", body: {
    emergencyInterruption: true,
    patient: originalRecord.patient,
    vitals: { oxygen: 89 },
    symptoms: [],
    conversation: [{ role: "patient", originalText: "preserved conversation" }],
    unmappedFindings: [{ originalText: "review item", reviewOnly: true }],
    hospitalId: "hospital-b",
    createdByStaffId: "forged",
  } });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.emergencyInterruption, true);
  assert.equal(result.provider, "deterministic-critical-safety");
  assert.equal(result.assessmentTrace.aiReview.attempts, 0);
  assert.equal(result.triageResult.priority, "Critical");
  const oxygenRule = result.triageResult.triggeredRules.find((rule) => rule.id === "CRITICAL_LOW_OXYGEN");
  assert.deepEqual(
    { observedValue: oxygenRule.observedValue, unit: oxygenRule.unit, operator: oxygenRule.operator, threshold: oxygenRule.threshold },
    { observedValue: 89, unit: "%", operator: "<", threshold: 90 }
  );
  assert.equal(result.immediateSafety.primaryRule.id, "CRITICAL_LOW_OXYGEN");
  assert.deepEqual(result.suggestedQuestions, []);
  assert.match(result.summary, /Immediate assessment by a qualified healthcare professional/);
  assert.equal(result.hospitalId, "hospital-a");
  assert.equal(result.createdByStaffId, "nurse-a");
  assert.deepEqual(result.conversation, [{ role: "patient", originalText: "preserved conversation" }]);
  const queue = await (await request("/api/queue?includeCompleted=true", { token: tokens["doctor-a"] })).json();
  assert.equal(queue.queue.some((assessment) => assessment.assessmentId === result.assessmentId), true);
  assert.equal((await request("/api/clinical-reasoning", { token: tokens["doctor-a"], method: "POST", body: { emergencyInterruption: true } })).status, 403);
  assert.equal((await request("/api/clinical-reasoning", { token: tokens["admin-a"], method: "POST", body: { emergencyInterruption: true } })).status, 403);
});

test("client emergency flag cannot bypass normal validation without a backend critical rule", async () => {
  const response = await request("/api/clinical-reasoning", { token: tokens["nurse-a"], method: "POST", body: {
    emergencyInterruption: true, patient: originalRecord.patient, vitals: { oxygen: 98 }, symptoms: [],
  } });
  assert.equal(response.status, 400);
  const denied = await request("/api/clinical-reasoning", { token: tokens["nurse-a"], method: "POST", body: {
    emergencyInterruption: true, patient: originalRecord.patient, vitals: {},
    symptoms: [{ id: "seizure", name: "seizure", present: false }],
  } });
  assert.equal(denied.status, 400);
  const boundary = await request("/api/clinical-reasoning", { token: tokens["nurse-a"], method: "POST", body: {
    emergencyInterruption: true, patient: originalRecord.patient, vitals: { oxygen: 90 }, symptoms: [],
  } });
  assert.equal(boundary.status, 400);
});

test("authenticated nurse conversation route preserves grounded v3 inline duration", async () => {
  const message = "મને બે દિવસથી તાવ છે";
  app.locals.conversationTurnGenerator = (input) => generateDevelopmentInterpreterTurn(input, {
    interpreterCall: async () => ({
      provider: "mock", model: "mock-v3",
      interpretation: {
        schemaVersion: 3, detectedLanguage: "Gujarati", englishMeaning: "I have had a fever for two days.",
        suggestedDialogueAction: "acknowledge_and_continue", suggestedQuestionKey: "symptom:fever:severity",
        interactionSignals: { answer: false, newInformation: true, correction: false, denial: false,
          patientQuestion: false, confusion: false, questionEcho: false, refusal: false, unknown: false },
        questionReference: { questionKey: null, isEcho: false, answersQuestion: false },
        questionAnswer: null, patientQuestion: null,
        symptomAssertions: [{ symptomId: "fever", status: "present", duration: null,
          severity: null, attributes: {}, evidenceText: "તાવ છે" }],
        corrections: [], unmappedFindings: [],
        acknowledgementIntent: { type: "information_noted", evidenceText: "તાવ છે" },
        needsClarification: false, confidence: 0.95,
      },
    }),
    fallbackGenerator: async () => { throw new Error("validated controller path must not fall back"); },
  });
  try {
    const response = await request("/api/conversation/turn", { token: tokens["nurse-a"], method: "POST", body: {
      patient: { language: "Gujarati" }, language: "Gujarati", patientMessage: message,
      conversation: [{ role: "patient", content: message, id: "route-message-1" }], existingSymptoms: [],
    } });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.symptoms.find(({ id }) => id === "fever").duration, "2 days");
    assert.equal(body.symptoms.find(({ id }) => id === "fever").evidence.originalText, message);
    assert.equal(body.questionKey, "symptom:fever:severity");
  } finally {
    delete app.locals.conversationTurnGenerator;
  }
});

test("doctor review uses authenticated identity and preserves existing fields", async () => {
  const response = await request("/api/doctor-review", { token: tokens["doctor-a"], method: "POST", body: {
    assessmentId: "assessment-a", hospitalId: "hospital-b", doctorReview: { doctorName: "Forged", doctorStaffId: "forged", hospitalId: "hospital-b", priorityDecision: "accepted", disposition: "Home Care", notes: "Reviewed" },
  } });
  assert.equal(response.status, 200);
  const detail = await (await request("/api/assessments/assessment-a", { token: tokens["doctor-a"] })).json();
  assert.deepEqual(detail.assessment.preservedField, { exact: true });
  assert.equal(detail.assessment.doctorReview.doctorName, "Doctor A");
  assert.equal(detail.assessment.doctorReview.doctorStaffId, "doctor-a");
  assert.equal(detail.assessment.doctorReview.hospitalId, "hospital-a");
});

test("completed history is doctor/admin read-only, hospital scoped, compact, and completed reviews are immutable", async () => {
  const doctorResponse = await request("/api/completed-assessments?limit=10&search=Test", { token: tokens["doctor-a"] });
  assert.equal(doctorResponse.status, 200);
  const doctorHistory = await doctorResponse.json();
  assert.equal(doctorHistory.assessments.some(({ assessmentId }) => assessmentId === "assessment-a"), true);
  const summary = doctorHistory.assessments.find(({ assessmentId }) => assessmentId === "assessment-a");
  assert.equal(summary.workflowStatus, "completed");
  assert.equal(summary.disposition, "Home Care");
  assert.equal(Object.hasOwn(summary, "vitals"), false);
  const fullDetail = await (await request("/api/assessments/assessment-a", { token: tokens["admin-a"] })).json();
  assert.equal(fullDetail.assessment.vitals.oxygen, 98);
  assert.equal(fullDetail.assessment.symptoms[0].evidence.originalText, "fixture evidence");
  assert.equal(fullDetail.assessment.symptoms[0].assertionHistory.length, 1);
  assert.equal(fullDetail.assessment.conversation.length, 1);
  assert.equal(fullDetail.assessment.unmappedFindings.length, 1);
  assert.equal(fullDetail.assessment.triageResult.triggeredRules[0].id, "TEST_RULE");
  assert.equal((await request("/api/completed-assessments", { token: tokens["admin-a"] })).status, 200);
  assert.equal((await request("/api/completed-assessments", { token: tokens["nurse-a"] })).status, 403);
  const otherHospital = await (await request("/api/completed-assessments", { token: tokens["doctor-b"] })).json();
  assert.equal(otherHospital.assessments.some(({ assessmentId }) => assessmentId === "assessment-a"), false);

  const before = await (await request("/api/assessments/assessment-a", { token: tokens["doctor-a"] })).json();
  const conflict = await request("/api/doctor-review", { token: tokens["doctor-a"], method: "POST", body: {
    assessmentId: "assessment-a",
    doctorReview: { priorityDecision: "overridden", finalPriority: "Critical", overrideReason: "replace", disposition: "Emergency Transfer" },
  } });
  assert.equal(conflict.status, 409);
  const after = await (await request("/api/assessments/assessment-a", { token: tokens["doctor-a"] })).json();
  assert.deepEqual(after.assessment.doctorReview, before.assessment.doctorReview);
  assert.equal(after.assessment.completedAt, before.assessment.completedAt);
  assert.equal(after.assessment.finalClinicalPriority, before.assessment.finalClinicalPriority);
});

test("hospital boundaries cover queue, list, detail, explanation and review", async () => {
  const queue = await (await request("/api/queue?includeCompleted=true", { token: tokens["doctor-b"] })).json();
  assert.ok(queue.queue.every((record) => record.assessmentId === "assessment-b"));
  const list = await (await request("/api/assessments", { token: tokens["doctor-b"] })).json();
  assert.ok(list.assessments.every((record) => record.assessmentId === "assessment-b"));
  assert.equal((await request("/api/assessments/assessment-a", { token: tokens["doctor-b"] })).status, 404);
  assert.equal((await request("/api/queue/assessment-a/explanation", { token: tokens["doctor-b"] })).status, 404);
  assert.equal((await request("/api/doctor-review", { token: tokens["doctor-b"], method: "POST", body: { assessmentId: "assessment-a", doctorReview: { priorityDecision: "accepted", disposition: "Home Care" } } })).status, 404);
});

test("legacy records are visible only to the configured hospital", async () => {
  assert.equal((await request("/api/assessments/legacy", { token: tokens["nurse-a"] })).status, 200);
  assert.equal((await request("/api/assessments/legacy", { token: tokens["doctor-b"] })).status, 404);
});
