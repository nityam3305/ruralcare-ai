import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "ruralcare-auth-http-"));
const assessmentFile = path.join(temporaryDirectory, "assessments.json");
const identityFile = path.join(temporaryDirectory, "identity.json");
const careOrderFile = path.join(temporaryDirectory, "care-orders.json");
const originalRecord = {
  assessmentId: "assessment-a", hospitalId: "hospital-a", createdByStaffId: "nurse-a",
  patient: { patientId: "RCP-patient-a", patientName: "Test Patient", age: 30, gender: "female", language: "Gujarati", phone: "+91 90000 00000" },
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
process.env.RURALCARE_IDENTITY_DATA_FILE = identityFile;
process.env.RURALCARE_CARE_ORDER_DATA_FILE = careOrderFile;
process.env.RURALCARE_LEGACY_ASSESSMENT_HOSPITAL_ID = "hospital-a";
process.env.GROQ_API_KEY = "";
process.env.OLLAMA_URL = "http://127.0.0.1:1";
const TEST_PASSWORD = ["test", "password"].join("-");
process.env.RURALCARE_AUTH_SECRET = "x".repeat(32);
process.env.RURALCARE_AUTH_USERS_JSON = JSON.stringify([
  { username: "nurse-a", displayName: "Nurse A", role: "nurse", hospitalId: "hospital-a", staffId: "nurse-a", password: TEST_PASSWORD },
  { username: "nurse-a2", displayName: "Nurse A2", role: "nurse", hospitalId: "hospital-a", staffId: "nurse-a2", password: TEST_PASSWORD },
  { username: "doctor-a", displayName: "Doctor A", role: "doctor", hospitalId: "hospital-a", staffId: "doctor-a", password: TEST_PASSWORD },
  { username: "admin-a", displayName: "Admin A", role: "hospital_admin", hospitalId: "hospital-a", staffId: "admin-a", password: TEST_PASSWORD },
  { username: "doctor-b", displayName: "Doctor B", role: "doctor", hospitalId: "hospital-b", staffId: "doctor-b", password: TEST_PASSWORD },
  { username: "nurse-b", displayName: "Nurse B", role: "nurse", hospitalId: "hospital-b", staffId: "nurse-b", password: TEST_PASSWORD },
  { username: "admin-b", displayName: "Admin B", role: "hospital-admin", hospitalId: "hospital-b", staffId: "admin-b", password: TEST_PASSWORD },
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
  for (const identity of ["nurse-a", "nurse-a2", "doctor-a", "admin-a", "doctor-b", "nurse-b", "admin-b"]) tokens[identity] = await login(identity);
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

test("public health is minimal and diagnostic AI endpoints require an administrator", async () => {
  const health = await request("/api/health");
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { success: true, status: "healthy" });
  assert.equal((await request("/api/health/details")).status, 401);
  assert.equal((await request("/api/health/details", { token: tokens["nurse-a"] })).status, 403);
  assert.equal((await request("/api/ollama")).status, 401);
  assert.equal((await request("/api/ollama/test", { method: "POST" })).status, 401);
  assert.equal((await request("/api/ollama/test", { token: tokens["doctor-a"], method: "POST" })).status, 403);
});

test("invalid usernames and passwords return the same generic login response", async () => {
  const missingUser = await request("/api/auth/login", { method: "POST", body: { username: "absent", password: "wrong" } });
  const wrongPassword = await request("/api/auth/login", { method: "POST", body: { username: "nurse-a", password: "wrong" } });
  assert.equal(missingUser.status, 401);
  assert.equal(wrongPassword.status, 401);
  assert.equal((await missingUser.json()).error, (await wrongPassword.json()).error);
});

test("transcription route is authenticated, nurse-only, bounded, and returns only normalized text metadata", async () => {
  const headers = { Authorization: `Bearer ${tokens["nurse-a"]}`, "Content-Type": "audio/webm", "X-Patient-Language": "Gujarati", "X-Audio-Duration-Seconds": "2" };
  app.locals.speechTranscriber = async ({ audio, mimeType, languageHint }) => {
    assert.equal(Buffer.isBuffer(audio), true); assert.match(mimeType, /^audio\/(?:webm|ogg)$/); assert.equal(languageHint, "Gujarati");
    return { transcript: "મને તાવ છે", language: "gu", confidence: null, provider: "mock", translatedText: null, warnings: [] };
  };
  try {
    const preflight = await fetch(`${baseUrl}/api/transcription`, {
      method: "OPTIONS",
      headers: {
        Origin: "http://localhost:5173",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,x-patient-language,x-audio-duration-seconds",
      },
    });
    assert.equal(preflight.status, 204);
    const allowedHeaders = String(preflight.headers.get("access-control-allow-headers") || "").toLowerCase();
    assert.match(allowedHeaders, /authorization/);
    assert.match(allowedHeaders, /x-patient-language/);
    assert.match(allowedHeaders, /x-audio-duration-seconds/);
    assert.equal((await fetch(`${baseUrl}/api/transcription`, { method: "POST", headers: { "Content-Type": "audio/webm" }, body: Buffer.from("audio") })).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/transcription`, { method: "POST", headers: { ...headers, Authorization: `Bearer ${tokens["doctor-a"]}` }, body: Buffer.from("audio") })).status, 403);
    const response = await fetch(`${baseUrl}/api/transcription`, { method: "POST", headers, body: Buffer.from("audio") });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.success, true);
    assert.equal(data.transcript, "મને તાવ છે");
    assert.equal(data.detectedLanguage, "gu");
    assert.equal(data.provider, "mock");
    assert.equal(Number.isFinite(data.latencyMs), true);
    assert.equal(JSON.stringify(data).includes("audio"), false);
    assert.equal((await fetch(`${baseUrl}/api/transcription`, { method: "POST", headers: { ...headers, "Content-Type": "video/mp4" }, body: Buffer.from("audio") })).status, 415);
    assert.equal((await fetch(`${baseUrl}/api/transcription`, { method: "POST", headers: { ...headers, "X-Audio-Duration-Seconds": "45" }, body: Buffer.from("audio") })).status, 422);
    const multipart = new FormData();
    multipart.append("audio", new Blob(["audio"], { type: "audio/ogg" }), "recording.ogg");
    const multipartResponse = await fetch(`${baseUrl}/api/transcription`, { method: "POST",
      headers: { Authorization: `Bearer ${tokens["nurse-a"]}`, "X-Patient-Language": "Gujarati", "X-Audio-Duration-Seconds": "2" }, body: multipart });
    assert.equal(multipartResponse.status, 200);
  } finally { delete app.locals.speechTranscriber; }
});

test("initial complaint extraction is nurse-only, provisional, multilingual and non-persistent", async () => {
  const before = JSON.parse(await fs.readFile(assessmentFile, "utf8")).length;
  const response = await request("/api/conversation/initial-context", { token: tokens["nurse-a"], method: "POST", body: { originalText: "mane fever che bau time thi", language: "Gujarati" } });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.context.originalText, "mane fever che bau time thi");
  const fever = data.context.findings.find((finding) => finding.id === "fever");
  assert.ok(fever); assert.equal(fever.verified, false); assert.equal(fever.duration, null); assert.equal(fever.source, "initial-complaint");
  assert.equal((await request("/api/conversation/initial-context", { token: tokens["doctor-a"], method: "POST", body: { originalText: "fever", language: "English" } })).status, 403);
  assert.equal(JSON.parse(await fs.readFile(assessmentFile, "utf8")).length, before);
});

test("optional Google bridge preserves initial text and translates only bounded utterances", async () => {
  const translatedInputs = [];
  app.locals.translationService = async ({ text, targetLanguage }) => {
    translatedInputs.push({ text, targetLanguage });
    return { success: true, originalText: text, translatedText: targetLanguage === "en"
      ? "I have a severe headache." : "સ્થાનિક પ્રશ્ન", sourceLanguage: "gu",
      targetLanguage, detectedLanguage: "gu", provider: "google-translate", latencyMs: 2,
      translationTrusted: true };
  };
  try {
    const initial = await request("/api/conversation/initial-context", { token: tokens["nurse-a"],
      method: "POST", body: { originalText: "અસલ દર્દી લખાણ", language: "Gujarati" } });
    assert.equal(initial.status, 200);
    const context = (await initial.json()).context;
    assert.equal(context.originalText, "અસલ દર્દી લખાણ");
    assert.equal(context.translatedText, "I have a severe headache.");
    assert.equal(context.translationSucceeded, true);
    assert.equal(context.findings.every((finding) => finding.verified === false), true);
    assert.equal(context.findings.every((finding) => finding.evidence?.originalText === "અસલ દર્દી લખાણ"), true);

    app.locals.conversationTurnGenerator = async () => ({
      assistantMessage: "સ્થાનિક fallback", assistantMessageEnglish: "Canonical next question?",
      questionKey: "general:additionalSymptoms", questionType: "general", patientReplyEnglish: "Patient reply",
      symptoms: [{ id: "fever", name: "Fever", present: true, duration: "2 days", severity: "mild" }],
      answeredInformation: [], conversationComplete: false,
      completion: { conversationComplete: false }, redFlags: { interruptConversation: false, hasRedFlag: false },
      requiresNurseReview: false, metadata: { source: "mock" },
    });
    const turn = await request("/api/conversation/turn", { token: tokens["nurse-a"], method: "POST", body: {
      patient: { language: "Gujarati" }, language: "Gujarati", patientMessage: "એક જવાબ",
      conversation: [], existingSymptoms: [],
    } });
    const turnBody = await turn.json();
    assert.equal(turn.status, 200);
    assert.equal(turnBody.assistantMessage, "સ્થાનિક પ્રશ્ન");
    assert.equal(turnBody.assistantMessageEnglish, "Canonical next question?");
    assert.deepEqual(translatedInputs.map(({ text }) => text), ["અસલ દર્દી લખાણ", "Canonical next question?"]);
  } finally {
    delete app.locals.translationService;
    delete app.locals.conversationTurnGenerator;
  }
});

test("doctor orders and nurse tasks are hospital scoped, explicit, atomic and role safe", async () => {
  const medicationInput = { assessmentId: "assessment-a", orderType: "medication", title: "Doctor-entered medication order", instructions: "Administer only as written by the doctor.", medicationName: "Explicit medicine", dose: "5 mg", route: "oral", schedule: { kind: "scheduled", dueAt: new Date(Date.now() + 3600000).toISOString() }, priority: "routine", idempotencyKey: "order-test-12345678" };
  assert.equal((await request("/api/care-orders", { token: tokens["nurse-a"], method: "POST", body: medicationInput })).status, 403);
  assert.equal((await request("/api/care-orders", { token: tokens["doctor-b"], method: "POST", body: medicationInput })).status, 404);
  const createdResponse = await request("/api/care-orders", { token: tokens["doctor-a"], method: "POST", body: medicationInput });
  assert.equal(createdResponse.status, 201); const created = (await createdResponse.json()).order;
  assert.equal(created.dose, "5 mg"); assert.equal(created.route, "oral"); assert.equal(created.hospitalId, "hospital-a");
  const replay = await request("/api/care-orders", { token: tokens["doctor-a"], method: "POST", body: medicationInput }); assert.equal((await replay.json()).replay, true);
  assert.equal((await request(`/api/care-orders/${created.id}/status`, { token: tokens["doctor-a"], method: "POST", body: { action: "completed", dose: "changed" } })).status, 403);
  const completed = await request(`/api/care-orders/${created.id}/status`, { token: tokens["nurse-a"], method: "POST", body: { action: "completed", dose: "changed", note: "Given as ordered" } });
  assert.equal(completed.status, 200); const completedOrder = (await completed.json()).order;
  assert.equal(completedOrder.dose, "5 mg"); assert.equal(completedOrder.execution.recordedBy.userId, "nurse-a");
  assert.equal((await (await request(`/api/care-orders/${created.id}/status`, { token: tokens["nurse-a"], method: "POST", body: { action: "completed" } })).json()).replay, true);
  const blood = (await (await request("/api/care-orders", { token: tokens["doctor-a"], method: "POST", body: { assessmentId: "assessment-a", orderType: "blood-product", title: "Explicit blood product task", instructions: "Follow the written doctor order and local verification process.", schedule: { kind: "as-directed" }, priority: "time-sensitive" } })).json()).order;
  assert.equal(blood.requiresDoubleCheck, true);
  assert.equal((await request(`/api/care-orders/${blood.id}/status`, { token: tokens["nurse-a"], method: "POST", body: { action: "completed" } })).status, 400);
  assert.equal((await request(`/api/care-orders/${blood.id}/status`, { token: tokens["nurse-a"], method: "POST", body: { action: "completed", doubleCheckAcknowledged: true } })).status, 200);
  assert.equal((await request("/api/care-orders", { token: tokens["admin-a"] })).status, 200);
  assert.equal((await request("/api/care-orders", { token: tokens["admin-a"], method: "POST", body: medicationInput })).status, 403);
});

test("login and me expose only the safe public identity projection for every role", async () => {
  for (const [username, displayName, role] of [
    ["nurse-a", "Nurse A", "nurse"],
    ["doctor-a", "Doctor A", "doctor"],
    ["admin-a", "Admin A", "hospital-admin"],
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

test("hospital administrators manage only same-hospital doctor and nurse accounts", async () => {
  assert.equal((await request("/api/hospital-admin/staff", { token: tokens["doctor-a"] })).status, 403);
  assert.equal((await request("/api/hospital-admin/staff", { token: tokens["nurse-a"] })).status, 403);
  const createdResponse = await request("/api/hospital-admin/staff", { token: tokens["admin-a"], method: "POST", body: {
    username: "new-doctor", displayName: "New Doctor", role: "doctor", password: "temporary-safe-password",
  } });
  assert.equal(createdResponse.status, 201);
  const created = (await createdResponse.json()).staff;
  assert.deepEqual(Object.keys(created).sort(), ["active", "createdAt", "displayName", "hospitalId", "role", "staffId", "username"]);
  assert.equal(created.hospitalId, "hospital-a");
  const storedIdentity = await fs.readFile(identityFile, "utf8");
  assert.doesNotMatch(storedIdentity, /temporary-safe-password/);
  assert.match(storedIdentity, /staff_created/);
  assert.equal((await request(`/api/hospital-admin/staff/${created.staffId}/status`, { token: tokens["admin-b"], method: "PATCH", body: { active: false } })).status, 404);

  const createdLogin = await request("/api/auth/login", { method: "POST", body: { username: "new-doctor", password: "temporary-safe-password" } });
  assert.equal(createdLogin.status, 200);
  const createdToken = (await createdLogin.json()).token;
  assert.equal((await request("/api/completed-assessments", { token: createdToken })).status, 200);
  const disabled = await request(`/api/hospital-admin/staff/${created.staffId}/status`, { token: tokens["admin-a"], method: "PATCH", body: { active: false } });
  assert.equal(disabled.status, 200);
  assert.equal((await request("/api/queue", { token: createdToken })).status, 401);
  assert.equal((await request("/api/auth/login", { method: "POST", body: { username: "new-doctor", password: "temporary-safe-password" } })).status, 401);
  assert.equal((await request(`/api/hospital-admin/staff/${created.staffId}/status`, { token: tokens["admin-a"], method: "PATCH", body: { active: true } })).status, 200);
  assert.equal((await request("/api/auth/login", { method: "POST", body: { username: "new-doctor", password: "temporary-safe-password" } })).status, 200);

  const forbiddenAdmin = await request("/api/hospital-admin/staff", { token: tokens["admin-a"], method: "POST", body: {
    username: "extra-admin", displayName: "Extra Admin", role: "hospital_admin", password: "temporary-safe-password",
  } });
  assert.equal(forbiddenAdmin.status, 400);
  const profile = await request("/api/hospital-admin/hospital", { token: tokens["admin-a"], method: "PATCH", body: {
    hospitalName: "Hospital A", location: "District A", contact: "office@example.test",
  } });
  assert.equal(profile.status, 200);
  assert.equal((await profile.json()).hospital.hospitalId, "hospital-a");
});

test("nurse can create a conversation turn and owned clinical assessment", async () => {
  const conversation = await request("/api/conversation/turn", { token: tokens["nurse-a"], method: "POST", body: { patient: { language: "Gujarati" }, patientMessage: "મને તાવ છે", conversation: [], existingSymptoms: [] } });
  assert.equal(conversation.status, 200);
  const clinical = await request("/api/clinical-reasoning", { token: tokens["nurse-a"], method: "POST", body: {
    hospitalId: "hospital-b", createdByStaffId: "forged", patient: { ...originalRecord.patient, patientId: undefined }, vitals: originalRecord.vitals, symptoms: originalRecord.symptoms,
  } });
  assert.equal(clinical.status, 200);
  const result = await clinical.json();
  const persisted = await (await request(`/api/assessments/${result.assessmentId}`, { token: tokens["nurse-a"] })).json();
  assert.equal(persisted.assessment.hospitalId, "hospital-a");
  assert.equal(persisted.assessment.createdByStaffId, "nurse-a");
  assert.match(persisted.assessment.patient.patientId, /^RCP-[0-9a-f-]{36}$/);
});

test("patient follow-up triggers a critical handoff through real HTTP routes", async () => {
  const symptom = { id: "headache", name: "Headache", present: true, severity: "severe", duration: null, attributes: {} };
  const question = { role: "assistant", content: "How long have you had the headache?", questionKey: "symptom:headache:duration" };
  const first = await request("/api/conversation/turn", { token: tokens["nurse-a"], method: "POST", body: {
    patient: { language: "English" }, patientMessage: "I don't remember exactly, a few days", conversation: [question], existingSymptoms: [symptom],
  } });
  assert.equal(first.status, 200);
  const duration = await first.json();
  assert.equal(duration.symptoms[0].duration, "a few days");
  assert.equal(duration.questionKey, "symptom:headache:suddenOnset");
  const conversation = [question, { role: "patient", content: "a few days" },
    { role: "assistant", content: duration.assistantMessage, questionKey: duration.questionKey }];
  const second = await request("/api/conversation/turn", { token: tokens["nurse-a"], method: "POST", body: {
    patient: { language: "English" }, patientMessage: "yeah", conversation, existingSymptoms: duration.symptoms,
  } });
  assert.equal(second.status, 200);
  const emergency = await second.json();
  assert.equal(emergency.safetyInterrupted, true);
  assert.ok(emergency.safety.rules.some((rule) => rule.id === "CRITICAL_SUDDEN_SEVERE_HEADACHE"));
  assert.equal(emergency.questionKey, null);
  const handoff = await request("/api/clinical-reasoning", { token: tokens["nurse-a"], method: "POST", body: {
    emergencyInterruption: true, idempotencyKey: "sudden-headache-synthetic-test-123", patient: originalRecord.patient,
    vitals: {}, symptoms: emergency.symptoms, conversation,
    emergencyHandoff: { status: "initiated", destinationType: "doctor" },
  } });
  assert.equal(handoff.status, 200);
  const result = await handoff.json();
  assert.equal(result.triageResult.priority, "Critical");
  assert.ok(result.triageResult.triggeredRules.some((rule) => rule.id === "CRITICAL_SUDDEN_SEVERE_HEADACHE"));
  assert.equal(result.hospitalId, "hospital-a");
});

test("critical emergency handoff permits partial nurse submission, skips AI, and enters hospital queue", async () => {
  const response = await request("/api/clinical-reasoning", { token: tokens["nurse-a"], method: "POST", body: {
    emergencyInterruption: true,
    idempotencyKey: "emergency-handoff-test-12345678",
    emergencyHandoff: { status: "initiated", priority: "Routine", triggeredAt: "2026-08-11T00:00:00.000Z", initiatedAt: "2026-08-11T00:01:00.000Z", initiatedBy: { userId: "forged", role: "doctor" }, reasonCodes: ["FORGED_RULE"], destinationType: "doctor", notes: "Contact designated doctor" },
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
  assert.equal(result.emergencyHandoff.status, "initiated");
  assert.equal(result.emergencyHandoff.initiatedBy.userId, "nurse-a");
  assert.equal(result.emergencyHandoff.initiatedBy.role, "nurse");
  assert.deepEqual(result.emergencyHandoff.reasonCodes, ["CRITICAL_LOW_OXYGEN"]);
  assert.equal(result.emergencyHandoff.persistenceStatus, "server_saved");
  assert.equal(Object.hasOwn(result.emergencyHandoff, "priority"), false);
  assert.deepEqual(result.conversation, [{ role: "patient", originalText: "preserved conversation" }]);
  const queue = await (await request("/api/queue?includeCompleted=true", { token: tokens["doctor-a"] })).json();
  assert.equal(queue.queue.some((assessment) => assessment.assessmentId === result.assessmentId), true);
  const detail = await (await request(`/api/assessments/${result.assessmentId}`, { token: tokens["doctor-a"] })).json();
  assert.equal(detail.assessment.emergencyHandoff.notes, "Contact designated doctor");
  assert.equal((await request(`/api/assessments/${result.assessmentId}`, { token: tokens["doctor-b"] })).status, 404);
  const replay = await request("/api/clinical-reasoning", { token: tokens["nurse-a"], method: "POST", body: {
    emergencyInterruption: true, idempotencyKey: "emergency-handoff-test-12345678", emergencyHandoff: { status: "initiated", priority: "Routine", triggeredAt: "2026-08-11T00:00:00.000Z", initiatedAt: "2026-08-11T00:01:00.000Z", initiatedBy: { userId: "forged", role: "doctor" }, reasonCodes: ["FORGED_RULE"], destinationType: "doctor", notes: "Contact designated doctor" },
    patient: originalRecord.patient, vitals: { oxygen: 89 }, symptoms: [], conversation: [{ role: "patient", originalText: "preserved conversation" }], unmappedFindings: [{ originalText: "review item", reviewOnly: true }], hospitalId: "hospital-b", createdByStaffId: "forged",
  } });
  assert.equal(replay.status, 200); assert.equal((await replay.json()).idempotencyReplay, true);
  const auditLog = await (await request(`/api/hospital-admin/audit-log?assessmentId=${encodeURIComponent(result.assessmentId)}`, { token: tokens["admin-a"] })).json();
  assert.equal(auditLog.events.filter((event) => event.eventType === "emergency_handoff_initiated").length, 1);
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

test("returning-patient lookup and clinical history are completed-only and hospital scoped", async () => {
  for (const identity of ["nurse-a", "doctor-a", "admin-a"]) {
    const response = await request("/api/patients/lookup?query=Test&limit=50", { token: tokens[identity] });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.patients.length, 1);
    assert.equal(body.patients[0].patient.patientId, "RCP-patient-a");
    assert.equal(body.patients[0].history.every((item) => item.assessmentId === "assessment-a"), true);
    assert.equal(body.patients[0].history[0].doctorReview.disposition, "Home Care");
  }
  const otherHospital = await (await request("/api/patients/lookup?query=Test", { token: tokens["doctor-b"] })).json();
  assert.deepEqual(otherHospital.patients, []);
  const shortQuery = await (await request("/api/patients/lookup?query=T", { token: tokens["nurse-a"] })).json();
  assert.deepEqual(shortQuery.patients, []);

  const emergency = await request("/api/clinical-reasoning", { token: tokens["nurse-a"], method: "POST", body: {
    emergencyInterruption: true,
    patient: { ...originalRecord.patient, patientName: "Current Snapshot Name" },
    vitals: { oxygen: 89 },
    symptoms: [],
  } });
  assert.equal(emergency.status, 200);
  const assessment = await emergency.json();
  assert.equal(assessment.patient.patientId, "RCP-patient-a");
  assert.equal(assessment.patient.patientName, "Current Snapshot Name");
  assert.equal(assessment.patientHistory.patientId, "RCP-patient-a");
  assert.equal(assessment.patientHistory.completedAssessments.some((item) => item.assessmentId === "assessment-a"), true);
  assert.equal(assessment.patientHistory.completedAssessments.every((item) => item.workflowStatus === "completed"), true);
  assert.equal(assessment.triageResult.priority, "Critical");
  assert.equal(assessment.reasoningHistoryMetadata.included, true);
  assert.equal(assessment.reasoningHistoryMetadata.maximumAssessmentsSent, 5);
  assert.equal(assessment.historicalContext.length > 0, true);

  const forged = await request("/api/clinical-reasoning", { token: tokens["nurse-a"], method: "POST", body: {
    emergencyInterruption: true,
    patient: { ...originalRecord.patient, patientId: "RCP-patient-b" },
    vitals: { oxygen: 89 }, symptoms: [],
  } });
  assert.equal(forged.status, 400);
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

test("clinical submissions are hospital-scoped and idempotent without changing deterministic triage", async () => {
  const idempotencyKey = "draft-idempotency-12345678";
  const body = { idempotencyKey, emergencyInterruption: true, patient: originalRecord.patient, vitals: { oxygen: 89 }, symptoms: [] };
  const firstResponse = await request("/api/clinical-reasoning", { token: tokens["nurse-a"], method: "POST", body });
  assert.equal(firstResponse.status, 200);
  const first = await firstResponse.json();
  assert.equal(first.triageResult.priority, "Critical");
  const replayResponse = await request("/api/clinical-reasoning", { token: tokens["nurse-a"], method: "POST", body });
  assert.equal(replayResponse.status, 200);
  const replay = await replayResponse.json();
  assert.equal(replay.assessmentId, first.assessmentId);
  assert.equal(replay.idempotencyReplay, true);
  const list = await (await request(`/api/assessments?search=${encodeURIComponent(first.assessmentId)}`, { token: tokens["nurse-a"] })).json();
  assert.equal(list.assessments.filter((item) => item.assessmentId === first.assessmentId).length, 1);

  const conflict = await request("/api/clinical-reasoning", { token: tokens["nurse-a"], method: "POST", body: { ...body, vitals: { oxygen: 88 } } });
  assert.equal(conflict.status, 409);
  assert.equal((await request("/api/clinical-reasoning", { token: tokens["nurse-a2"], method: "POST", body })).status, 409);
  const otherHospital = await request("/api/clinical-reasoning", { token: tokens["nurse-b"], method: "POST", body });
  assert.equal(otherHospital.status, 200);
  assert.notEqual((await otherHospital.json()).assessmentId, first.assessmentId);
});

test("admin audit log is read-only, hospital scoped, filtered, bounded and safely projected", async () => {
  assert.equal((await request("/api/hospital-admin/audit-log", { token: tokens["doctor-a"] })).status, 403);
  assert.equal((await request("/api/hospital-admin/audit-log", { token: tokens["nurse-a"] })).status, 403);
  const response = await request("/api/hospital-admin/audit-log?limit=9999", { token: tokens["admin-a"] });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.pagination.limit, 200);
  assert.equal(body.events.length > 0, true);
  assert.equal(body.events.every((event, index, events) => index === 0 || events[index - 1].timestamp >= event.timestamp), true);
  assert.equal(body.events.some((event) => event.eventType === "staff_created"), true);
  assert.equal(body.events.some((event) => event.eventType === "doctor_review_submitted"), true);
  assert.equal(body.events.some((event) => event.eventType === "clinical_reasoning_fallback"), true);
  assert.doesNotMatch(JSON.stringify(body), /passwordHash|temporary-safe-password|RURALCARE_AUTH|access_token/i);

  const filtered = await (await request("/api/hospital-admin/audit-log?eventType=staff_created&limit=1&offset=0", { token: tokens["admin-a"] })).json();
  assert.equal(filtered.events.every((event) => event.eventType === "staff_created"), true);
  assert.equal(filtered.pagination.returned <= 1, true);
  const literal = await (await request("/api/hospital-admin/audit-log?search=%5Bliteral%5D", { token: tokens["admin-a"] })).json();
  assert.deepEqual(literal.events, []);
  const hospitalB = await (await request("/api/hospital-admin/audit-log?search=assessment-a", { token: tokens["admin-b"] })).json();
  assert.deepEqual(hospitalB.events, []);
  assert.equal((await request("/api/hospital-admin/audit-log", { token: tokens["admin-a"], method: "DELETE" })).status, 404);
});
