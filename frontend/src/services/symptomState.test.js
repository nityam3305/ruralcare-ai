import assert from "node:assert/strict";
import test from "node:test";

import {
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
