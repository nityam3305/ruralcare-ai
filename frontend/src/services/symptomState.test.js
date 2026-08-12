import assert from "node:assert/strict";
import test from "node:test";

import {
  createNurseSymptom,
  formatSymptomsForAssessment,
  mergeStructuredSymptoms,
} from "./symptomState.js";

const fever = (overrides = {}) => ({
  id: "fever",
  name: "Fever",
  present: true,
  duration: null,
  severity: null,
  confidence: 0.94,
  attributes: {},
  source: "patient",
  ...overrides,
});

test("Gujarati fever retains its catalog ID through duration and severity turns", () => {
  let state = mergeStructuredSymptoms([], [fever()], "મને તાવ છે");
  state = mergeStructuredSymptoms(state, [fever({ duration: "3 days" })], "ત્રણ દિવસથી");
  state = mergeStructuredSymptoms(
    state,
    [fever({ duration: "3 days", severity: "moderate", attributes: { intermittent: true } })],
    "મધ્યમ છે",
  );

  assert.deepEqual(
    formatSymptomsForAssessment(state).map(({ id, present, duration, severity, attributes }) => ({
      id, present, duration, severity, attributes,
    })),
    [{
      id: "fever",
      present: true,
      duration: "3 days",
      severity: "moderate",
      attributes: { intermittent: true },
    }],
  );
});

test("multiple symptoms from one Gujarati message keep distinct stable catalog IDs", () => {
  const state = mergeStructuredSymptoms([], [
    fever(),
    {
      id: "cough",
      name: "Cough",
      present: true,
      duration: "2 days",
      severity: "mild",
      confidence: 0.9,
      attributes: { type: "dry" },
    },
  ], "મને તાવ અને સૂકી ઉધરસ છે");

  assert.deepEqual(state.map(({ id }) => id), ["fever", "cough"]);
  assert.equal(state[1].attributes.type, "dry");
});

test("Gujarati negation remains a denied clinical assertion, not a UI verification status", () => {
  const [symptom] = mergeStructuredSymptoms([], [
    fever({ present: false, confidence: 0.98 }),
  ], "મને તાવ નથી");

  assert.equal(symptom.id, "fever");
  assert.equal(symptom.present, false);
  assert.equal(symptom.displayStatus, "confirmed");
});

test("latest correction replaces present and denied assertions in both directions", () => {
  let state = mergeStructuredSymptoms([], [fever({ present: true })], "મને તાવ છે");
  state = mergeStructuredSymptoms(state, [fever({ present: false })], "ના, મને તાવ નથી");
  assert.equal(state[0].present, false);

  state = mergeStructuredSymptoms(state, [fever({ present: true })], "હા, હવે તાવ છે");
  assert.equal(state[0].present, true);
  assert.equal(state[0].id, "fever");
});

test("longer conversations replace existing state without duplicating symptoms or losing answered fields", () => {
  let state = mergeStructuredSymptoms([], [fever()], "મને તાવ છે");
  for (let turn = 1; turn <= 10; turn += 1) {
    state = mergeStructuredSymptoms(state, [fever({
      duration: "4 days",
      severity: "severe",
      attributes: { onset: "gradual", answeredTurn: turn },
    })], `ગુજરાતી જવાબ ${turn}`);
  }

  assert.equal(state.length, 1);
  assert.equal(state[0].id, "fever");
  assert.equal(state[0].duration, "4 days");
  assert.equal(state[0].severity, "severe");
  assert.equal(state[0].attributes.answeredTurn, 10);
});

test("adding later symptoms cannot erase resolved fields on an earlier symptom", () => {
  const headache = {
    id: "headache", name: "Headache", present: true, duration: "2 months",
    severity: "mild", onset: "gradual", progression: "unchanged",
    attributes: { suddenOnset: false }, confidence: 0.9,
  };
  let state = mergeStructuredSymptoms([], [headache], "headache history");
  state = mergeStructuredSymptoms(state, [
    { id: "headache", name: "Headache", present: true, attributes: {} },
    { id: "vomiting", name: "Vomiting", present: true, duration: null, severity: null, attributes: { blood: true } },
  ], "new vomiting");

  const retained = state.find(({ id }) => id === "headache");
  assert.equal(retained.duration, "2 months");
  assert.equal(retained.severity, "mild");
  assert.equal(retained.onset, "gradual");
  assert.equal(retained.progression, "unchanged");
  assert.equal(retained.attributes.suddenOnset, false);
});

test("three-symptom partial updates merge attributes without replacing sibling state", () => {
  let state = mergeStructuredSymptoms([], [
    fever({ duration: "3 days", severity: "moderate" }),
    { id: "headache", present: true, duration: "1 week", severity: "mild", attributes: { suddenOnset: false } },
    { id: "diarrhea", present: true, duration: "1 day", severity: null, attributes: { frequency: 4 } },
  ], "initial symptoms");
  state = mergeStructuredSymptoms(state, [
    { id: "diarrhea", present: true, attributes: { blood: false } },
  ], "diarrhea answer");

  assert.equal(state.find(({ id }) => id === "fever").severity, "moderate");
  assert.equal(state.find(({ id }) => id === "headache").attributes.suddenOnset, false);
  assert.deepEqual(state.find(({ id }) => id === "diarrhea").attributes, { frequency: 4, blood: false });
});

test("frontend/backend round trips deduplicate identical assertion evidence", () => {
  const evidence = {
    assertionId: "message-1:fever:present",
    symptomId: "fever",
    assertion: "present",
    origin: "patient",
    extractionMethod: "deterministic",
    originalText: "મને તાવ છે",
    normalizedText: "મને તાવ છે",
    messageId: "message-1",
    timestamp: "2026-08-04T10:00:00.000Z",
    confidence: 0.9,
  };
  const payload = fever({ evidence, assertionHistory: [evidence] });
  const once = mergeStructuredSymptoms([], [payload]);
  const twice = mergeStructuredSymptoms(once, [payload]);
  assert.equal(twice[0].assertionHistory.length, 1);
});

test("structured correction history survives formatting with clinical fields intact", () => {
  const present = {
    assertionId: "message-1:fever:present", symptomId: "fever", assertion: "present",
    origin: "patient", extractionMethod: "model", originalText: "તાવ છે", normalizedText: "તાવ છે",
    messageId: "message-1", timestamp: null, confidence: 0.8,
  };
  const denied = {
    assertionId: "message-2:fever:denied", symptomId: "fever", assertion: "denied",
    origin: "patient", extractionMethod: "model", originalText: "તાવ નથી", normalizedText: "તાવ not",
    messageId: "message-2", timestamp: null, confidence: 0.7,
  };
  const [result] = formatSymptomsForAssessment([fever({
    present: false,
    duration: "2 days",
    severity: "mild",
    attributes: { intermittent: true },
    displayStatus: "needs-verification",
    evidence: denied,
    assertionHistory: [present, denied],
  })]);
  assert.equal(result.present, false);
  assert.equal(result.correctionCount, 1);
  assert.equal(result.duration, "2 days");
  assert.equal(result.severity, "mild");
  assert.deepEqual(result.attributes, { intermittent: true });
  assert.equal(result.displayStatus, "needs-verification");
});

test("legacy string evidence remains displayable with unknown provenance", () => {
  const [result] = formatSymptomsForAssessment([fever({ evidence: "Legacy fever evidence" })]);
  assert.equal(result.evidence.originalText, "Legacy fever evidence");
  assert.equal(result.evidence.origin, "unknown");
  assert.equal(result.evidence.extractionMethod, "unknown");
});

test("nurse-added evidence keeps distinct consistent symptom and message IDs through formatting", () => {
  const symptomId = "symptom-123";
  const messageId = "nurse-456";
  const symptom = createNurseSymptom({
    name: "Fever",
    symptomId,
    messageId,
    timestamp: "2026-08-04T12:00:00.000Z",
  });

  assert.notEqual(symptom.id, symptom.evidence.messageId);
  assert.equal(symptom.id, symptomId);
  assert.equal(symptom.evidence.symptomId, symptomId);
  assert.equal(symptom.evidence.messageId, messageId);
  assert.equal(symptom.evidence.assertionId, `${messageId}:${symptomId}:present`);

  const [formatted] = formatSymptomsForAssessment([symptom]);
  assert.equal(formatted.id, symptomId);
  assert.equal(formatted.evidence.symptomId, symptomId);
  assert.equal(formatted.evidence.messageId, messageId);
  assert.equal(formatted.evidence.assertionId, `${messageId}:${symptomId}:present`);
});
