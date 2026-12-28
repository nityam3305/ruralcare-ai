import assert from "node:assert/strict";
import test from "node:test";

import { calculateCriticalWarnings, calculateWarnings } from "./assessmentWarnings.js";
import { evaluateImmediateCriticalSafety } from "../../../backend/services/triageEngine.js";

const emptyVitals = {
  oxygen: "",
  temperature: "",
  heartRate: "",
  respiratoryRate: "",
};

test("sudden severe headache produces a matching emergency warning on the client and server", () => {
  const symptom = { id: "headache", name: "Headache", present: true, severity: "severe", attributes: { suddenOnset: true } };
  const id = "CRITICAL_SUDDEN_SEVERE_HEADACHE";
  assert.equal(calculateCriticalWarnings({}, [symptom]).some((warning) => warning.id === id), true);
  assert.equal(evaluateImmediateCriticalSafety({ symptoms: [symptom] }).rules.some((rule) => rule.id === id), true);
  for (const changed of [{ ...symptom, present: false }, { ...symptom, severity: "mild" }, { ...symptom, attributes: { suddenOnset: false } }]) {
    assert.equal(calculateCriticalWarnings({}, [changed]).some((warning) => warning.id === id), false);
    assert.equal(evaluateImmediateCriticalSafety({ symptoms: [changed] }).rules.some((rule) => rule.id === id), false);
  }
});

test("no breathing symptom does not throw or produce a breathing warning", () => {
  assert.doesNotThrow(() => calculateWarnings(emptyVitals, []));
  assert.equal(
    calculateWarnings(emptyVitals, []).some(
      (warning) => warning.rule === "URGENT_BREATHING_DIFFICULTY"
    ),
    false
  );
});

test("denied breathing symptom produces no breathing warning", () => {
  const warnings = calculateWarnings(emptyVitals, [
    {
      id: "breathingDifficulty",
      name: "Breathing difficulty",
      present: false,
      displayStatus: "confirmed",
    },
  ]);

  assert.equal(
    warnings.some((warning) => warning.rule === "URGENT_BREATHING_DIFFICULTY"),
    false
  );
});

test("present breathing symptom produces the existing warning", () => {
  const warnings = calculateWarnings(emptyVitals, [
    {
      id: "breathingDifficulty",
      name: "Breathing difficulty",
      present: true,
      displayStatus: "confirmed",
    },
  ]);

  assert.deepEqual(warnings, [
    {
      id: "breathing-difficulty",
      severity: "urgent",
      title: "Breathing difficulty reported",
      reason: "Breathing difficulty was confirmed and requires prompt assessment.",
      rule: "URGENT_BREATHING_DIFFICULTY",
    },
  ]);
});

test("frontend critical rules match backend rule IDs and exact operator boundaries", () => {
  const cases = [
    ["oxygen", 89, "CRITICAL_LOW_OXYGEN", true], ["oxygen", 90, "CRITICAL_LOW_OXYGEN", false],
    ["respiratoryRate", 31, "CRITICAL_HIGH_RESPIRATORY_RATE", true], ["respiratoryRate", 30, "CRITICAL_HIGH_RESPIRATORY_RATE", false],
    ["systolic", 89, "CRITICAL_LOW_SYSTOLIC_BP", true], ["systolic", 90, "CRITICAL_LOW_SYSTOLIC_BP", false],
    ["heartRate", 131, "CRITICAL_HIGH_HEART_RATE", true], ["heartRate", 130, "CRITICAL_HIGH_HEART_RATE", false],
    ["heartRate", 39, "CRITICAL_LOW_HEART_RATE", true], ["heartRate", 40, "CRITICAL_LOW_HEART_RATE", false],
    ["temperature", 40, "CRITICAL_VERY_HIGH_TEMPERATURE", true], ["temperature", 39.9, "CRITICAL_VERY_HIGH_TEMPERATURE", false],
    ["temperature", 34.9, "CRITICAL_VERY_LOW_TEMPERATURE", true], ["temperature", 35, "CRITICAL_VERY_LOW_TEMPERATURE", false],
  ];
  for (const [field, value, id, expected] of cases) {
    const vitals = { [field]: value };
    const frontend = calculateCriticalWarnings(vitals, []).some((rule) => rule.id === id);
    const backend = evaluateImmediateCriticalSafety({ vitals, symptoms: [] }).rules.some((rule) => rule.id === id);
    assert.equal(frontend, expected, `${id} frontend boundary`);
    assert.equal(frontend, backend, `${id} parity`);
  }
  const symptoms = [{ id: "breathingDifficulty", name: "Breathing difficulty", present: true }];
  assert.equal(calculateCriticalWarnings({ oxygen: 93 }, symptoms).some((rule) => rule.id === "CRITICAL_BREATHING_WITH_LOW_OXYGEN"), true);
  assert.equal(calculateCriticalWarnings({ oxygen: 94 }, symptoms).some((rule) => rule.id === "CRITICAL_BREATHING_WITH_LOW_OXYGEN"), false);
});

test("denied critical symptoms never interrupt", () => {
  assert.equal(calculateCriticalWarnings({}, [{ name: "seizure", present: false }]).length, 0);
  assert.equal(calculateCriticalWarnings({}, [{ name: "seizure", present: true }])[0].id, "CRITICAL_RED_FLAG_SYMPTOM");
});
