import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createConversationState, normalizeConversationState, OFFLINE_CONVERSATION_TEMPLATES, seedConversationStateFromInitialComplaint, selectDeterministicStateQuestion, updateConversationState } from "./conversationState.js";
import { extractSymptoms } from "./symptomExtractor.js";

const fixtures = JSON.parse(await readFile(new URL("../evaluation/conversationState.fixtures.json", import.meta.url), "utf8"));

test("resolved duration remains monotonic across valid and invalid severity replies", () => {
  let state = createConversationState("2026-01-01T00:00:00.000Z");
  state.symptoms.fever = {
    present: true, currentStatus: "present", duration: null, durationMetadata: null,
    severity: null, onset: null, progression: null, associatedFindings: [], confidence: 0.9,
    needsClarification: ["duration", "severity"], evidence: [],
  };
  const durationQuestion = selectDeterministicStateQuestion(state, "Romanized Gujarati");
  state = updateConversationState({ state, patientMessage: "2-3 divas", priorQuestion: durationQuestion });
  assert.equal(state.symptoms.fever.duration, "2-3 days");
  assert.ok(state.resolvedQuestions.includes("symptom:fever:duration"));
  const severityQuestion = selectDeterministicStateQuestion(state, "Romanized Gujarati");
  assert.equal(severityQuestion.questionKey, "symptom:fever:severity");
  state = updateConversationState({ state, patientMessage: "samaj nathi", priorQuestion: severityQuestion, nextQuestion: severityQuestion });
  assert.equal(state.symptoms.fever.duration, "2-3 days");
  assert.equal(state.lastQuestion.questionKey, "symptom:fever:severity");
  state = updateConversationState({ state, patientMessage: "vadhaare", priorQuestion: severityQuestion });
  assert.equal(state.symptoms.fever.severity, "severe");
  assert.equal(state.symptoms.fever.duration, "2-3 days");
  assert.ok(state.resolvedQuestions.includes("symptom:fever:severity"));
  assert.notEqual(selectDeterministicStateQuestion(state)?.questionKey, "symptom:fever:duration");
});

test("contextual attribute answers resolve monotonically without root-field reconstruction", () => {
  let state = createConversationState("2026-01-01T00:00:00.000Z");
  state.symptoms.diarrhea = { present: true, currentStatus: "present", duration: "3 days",
    durationMetadata: null, severity: null, attributes: {}, onset: null, progression: null,
    associatedFindings: [], confidence: 0.9, needsClarification: [], evidence: [] };
  const frequency = { questionKey: "symptom:diarrhea:frequency", questionType: "frequency" };
  state = updateConversationState({ state, patientMessage: "5 thi 6 vaar", priorQuestion: frequency,
    nextQuestion: { questionKey: "symptom:diarrhea:blood", questionType: "blood" }, symptoms: [{
      id: "diarrhea", present: true, duration: "3 days", severity: null,
      attributes: { frequency: { type: "range", min: 5, max: 6, unit: "times_per_day" } },
    }] });
  assert.deepEqual(state.symptoms.diarrhea.attributes.frequency,
    { type: "range", min: 5, max: 6, unit: "times_per_day" });
  assert.ok(state.resolvedQuestions.includes(frequency.questionKey));
  const before = [...state.resolvedQuestions];
  state = updateConversationState({ state, patientMessage: "ha",
    priorQuestion: { questionKey: "symptom:diarrhea:blood", questionType: "blood" },
    nextQuestion: { questionKey: "symptom:abdominalPain:duration", questionType: "duration" },
    symptoms: [{ id: "diarrhea", present: true, duration: "3 days", severity: null,
      attributes: { frequency: { type: "range", min: 5, max: 6, unit: "times_per_day" }, blood: true } }] });
  assert.equal(state.symptoms.diarrhea.attributes.blood, true);
  assert.deepEqual(state.symptoms.diarrhea.attributes.frequency,
    { type: "range", min: 5, max: 6, unit: "times_per_day" });
  assert.deepEqual(state.resolvedQuestions.slice(0, before.length), before);
  assert.ok(state.resolvedQuestions.includes("symptom:diarrhea:blood"));
  assert.ok(!state.unresolvedQuestions.some(({ questionKey }) => questionKey === frequency.questionKey));
});
test("false boolean answers persist and their exact question keys resolve monotonically", () => {
  let state = createConversationState("2026-01-01T00:00:00.000Z");
  state.symptoms.diarrhea = { present: true, currentStatus: "present", duration: "2 days",
    durationMetadata: null, severity: null, attributes: {}, onset: null, progression: null,
    associatedFindings: [], confidence: 0.9, needsClarification: [], evidence: [] };
  const blood = { questionKey: "symptom:diarrhea:blood", questionType: "blood" };
  state = updateConversationState({ state, patientMessage: "no", priorQuestion: blood });
  assert.equal(state.symptoms.diarrhea.attributes.blood, false);
  assert.ok(state.resolvedQuestions.includes(blood.questionKey));
  const resolvedAfterBlood = [...state.resolvedQuestions];
  const currentStatus = { questionKey: "symptom:diarrhea:currentStatus", questionType: "currentStatus" };
  state = updateConversationState({ state, patientMessage: "no", priorQuestion: currentStatus });
  assert.equal(state.symptoms.diarrhea.present, false);
  assert.equal(state.symptoms.diarrhea.currentStatus, "absent");
  assert.deepEqual(state.resolvedQuestions.slice(0, resolvedAfterBlood.length), resolvedAfterBlood);
  assert.ok(state.resolvedQuestions.includes(currentStatus.questionKey));
  const additional = { questionKey: "general:additionalSymptoms", questionType: "general" };
  state = updateConversationState({ state, patientMessage: "no", priorQuestion: additional });
  assert.equal(state.generalAnswers.additionalSymptoms, false);
  assert.ok(state.resolvedQuestions.includes(additional.questionKey));
  assert.ok(!state.unresolvedQuestions.some(({ questionKey }) => questionKey === additional.questionKey));
});

test("resolved headache fields and keys survive adding and answering vomiting", () => {
  let state = createConversationState("2026-01-01T00:00:00.000Z");
  state.symptoms.headache = {
    present: true, currentStatus: "present", duration: null, durationMetadata: null,
    severity: null, attributes: {}, onset: null, progression: null,
    associatedFindings: [], confidence: 0.9,
    needsClarification: ["duration", "severity"], evidence: [],
  };
  state.symptoms.diarrhea = {
    present: true, currentStatus: "present", duration: "1 day", durationMetadata: null,
    severity: null, attributes: { frequency: 3, blood: false }, onset: null, progression: null,
    associatedFindings: [], confidence: 0.9, needsClarification: [], evidence: [],
  };

  const duration = { questionKey: "symptom:headache:duration", questionType: "duration" };
  state = updateConversationState({ state, patientMessage: "2 months", priorQuestion: duration });
  const severity = { questionKey: "symptom:headache:severity", questionType: "severity" };
  state = updateConversationState({ state, patientMessage: "mild", priorQuestion: severity });
  const onset = { questionKey: "symptom:headache:suddenOnset", questionType: "suddenOnset" };
  state = updateConversationState({ state, patientMessage: "no", priorQuestion: onset });
  const resolvedBeforeAddition = [...state.resolvedQuestions];

  state = updateConversationState({
    state,
    patientMessage: "new symptoms",
    symptoms: [
      { id: "headache", present: true, duration: null, severity: null, attributes: {} },
      { id: "diarrhea", present: true, duration: null, severity: null, attributes: {} },
      { id: "vomiting", present: true, duration: null, severity: null, attributes: {} },
    ],
    initialComplaintContext: {
      originalText: "initial headache",
      findings: [{ symptomId: "headache", present: true }],
    },
  });

  assert.equal(state.symptoms.headache.duration, "2 months");
  assert.equal(state.symptoms.headache.severity, "mild");
  assert.equal(state.symptoms.headache.attributes.suddenOnset, false);
  assert.deepEqual(state.resolvedQuestions.slice(0, resolvedBeforeAddition.length), resolvedBeforeAddition);
  assert.ok(!state.unresolvedQuestions.some(({ questionKey }) => resolvedBeforeAddition.includes(questionKey)));
});

test("three-symptom updates retain every independent root field and attribute", () => {
  let state = createConversationState("2026-01-01T00:00:00.000Z");
  state.symptoms = {
    headache: { present: true, currentStatus: "present", duration: "2 months", durationMetadata: null,
      severity: "mild", attributes: { suddenOnset: false }, onset: "gradual", progression: "stable",
      associatedFindings: [], confidence: 0.9, needsClarification: [], evidence: [] },
    diarrhea: { present: true, currentStatus: "present", duration: "2 days", durationMetadata: null,
      severity: null, attributes: { frequency: 5, blood: false }, onset: null, progression: null,
      associatedFindings: [], confidence: 0.9, needsClarification: [], evidence: [] },
  };
  state.resolvedQuestions = ["symptom:headache:duration", "symptom:headache:severity",
    "symptom:headache:suddenOnset", "symptom:diarrhea:duration", "symptom:diarrhea:frequency"];

  state = updateConversationState({ state, patientMessage: "another symptom", symptoms: [
    { id: "vomiting", present: true, duration: null, severity: null, attributes: { blood: true } },
  ] });

  assert.equal(state.symptoms.headache.onset, "gradual");
  assert.equal(state.symptoms.headache.progression, "stable");
  assert.equal(state.symptoms.headache.attributes.suddenOnset, false);
  assert.deepEqual(state.symptoms.diarrhea.attributes, { frequency: 5, blood: false });
  assert.equal(state.symptoms.vomiting.attributes.blood, true);
  assert.equal(state.resolvedQuestions.length, 5);
});

function runFixture(fixture) {
  let state = seedConversationStateFromInitialComplaint(null, fixture.initialComplaint || null, "2026-01-01T00:00:00.000Z");
  let lastQuestion = null;
  for (let index = 0; index < fixture.turns.length; index += 1) {
    const text = fixture.turns[index]; const symptoms = extractSymptoms({ patientMessage: text }).extractedSymptoms;
    state = updateConversationState({ state, symptoms, patientMessage: text, priorQuestion: lastQuestion, source: "typed", timestamp: `2026-01-01T00:0${index}:00.000Z` });
    const question = selectDeterministicStateQuestion(state, fixture.language);
    if (question) { state = updateConversationState({ state, symptoms: [], patientMessage: "", nextQuestion: question }); lastQuestion = question; }
  }
  return state;
}

test("state initialization and corrupt-state handling are backward compatible", () => {
  assert.equal(createConversationState().schemaVersion, 1); assert.deepEqual(normalizeConversationState({ broken: true }).symptoms, {});
});

test("22 multi-turn state fixtures preserve stable IDs, evidence and contextual slots", () => {
  assert.ok(fixtures.length >= 20);
  for (const fixture of fixtures) {
    const state = runFixture(fixture); const symptom = state.symptoms[fixture.symptomId]; assert.ok(symptom, fixture.id);
    const expected = fixture.expected;
    if (Object.hasOwn(expected, "present")) assert.equal(symptom.present, expected.present, fixture.id);
    if (expected.status) assert.equal(symptom.currentStatus, expected.status, fixture.id);
    if (expected.duration) assert.equal(symptom.duration, expected.duration, fixture.id);
    if (expected.severity) assert.equal(symptom.severity, expected.severity, fixture.id);
    if (expected.evidenceCount) assert.ok(symptom.evidence.length >= expected.evidenceCount, fixture.id);
    if (expected.uniqueSymptom) assert.equal(Object.keys(state.symptoms).filter((id) => id === fixture.symptomId).length, 1, fixture.id);
    if (expected.clarification) assert.ok(symptom.needsClarification.includes(expected.clarification), fixture.id);
    if (expected.source) assert.equal(symptom.evidence[0].source, expected.source, fixture.id);
    if (expected.noRepeat) assert.ok(!state.unresolvedQuestions.some((item) => item.questionKey === `symptom:${fixture.symptomId}:${expected.noRepeat}`), fixture.id);
  }
});

test("question selection is deterministic, prioritized and bounded to one", () => {
  const state = createConversationState(); state.symptoms.fever = { present: true, currentStatus: "present", duration: null, durationMetadata: null, severity: null, onset: null, progression: null, associatedFindings: [], confidence: .8, needsClarification: ["severity", "duration", "contradiction"], evidence: [] };
  assert.equal(selectDeterministicStateQuestion(state).questionType, "contradiction"); state.unresolvedQuestions.push({ questionKey: "symptom:fever:contradiction" }); assert.equal(selectDeterministicStateQuestion(state).questionType, "duration");
});

test("offline templates cover required languages and never contain clinical advice", () => {
  for (const language of ["English", "Gujarati", "Romanized Gujarati", "Hindi", "Hinglish"]) for (const type of ["duration", "currentStatus", "severity", "onset", "progression", "contradiction"]) assert.ok(OFFLINE_CONVERSATION_TEMPLATES[language][type]);
  assert.doesNotMatch(JSON.stringify(OFFLINE_CONVERSATION_TEMPLATES), /diagnos|medicine|treatment|priority/i);
});

test("state has no triage or verification authority fields", () => {
  const serialized = JSON.stringify(runFixture(fixtures[0])); assert.doesNotMatch(serialized, /triage|priority|verified/i);
});
