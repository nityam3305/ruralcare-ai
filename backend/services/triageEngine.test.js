import assert from "node:assert/strict";
import test from "node:test";
import { evaluateImmediateCriticalSafety } from "./triageEngine.js";

const cases = [
  ["CRITICAL_LOW_OXYGEN", "oxygen", 89, true], ["CRITICAL_LOW_OXYGEN", "oxygen", 90, false],
  ["CRITICAL_HIGH_RESPIRATORY_RATE", "respiratoryRate", 31, true], ["CRITICAL_HIGH_RESPIRATORY_RATE", "respiratoryRate", 30, false],
  ["CRITICAL_LOW_SYSTOLIC_BP", "systolic", 89, true], ["CRITICAL_LOW_SYSTOLIC_BP", "systolic", 90, false],
  ["CRITICAL_HIGH_HEART_RATE", "heartRate", 131, true], ["CRITICAL_HIGH_HEART_RATE", "heartRate", 130, false],
  ["CRITICAL_LOW_HEART_RATE", "heartRate", 39, true], ["CRITICAL_LOW_HEART_RATE", "heartRate", 40, false],
  ["CRITICAL_VERY_HIGH_TEMPERATURE", "temperature", 40, true], ["CRITICAL_VERY_HIGH_TEMPERATURE", "temperature", 39.9, false],
  ["CRITICAL_VERY_LOW_TEMPERATURE", "temperature", 34.9, true], ["CRITICAL_VERY_LOW_TEMPERATURE", "temperature", 35, false],
];

test("immediate safety preserves every reviewed critical vital operator and boundary", () => {
  for (const [ruleId, field, value, expected] of cases) {
    const result = evaluateImmediateCriticalSafety({ vitals: { [field]: value } });
    assert.equal(result.rules.some(({ id }) => id === ruleId), expected, `${ruleId} at ${value}`);
  }
});

test("breathing with reduced oxygen uses the reviewed critical combination boundary", () => {
  const symptom = { name: "breathing difficulty", present: true };
  assert.equal(evaluateImmediateCriticalSafety({ vitals: { oxygen: 93 }, symptoms: [symptom] }).rules
    .some(({ id }) => id === "CRITICAL_BREATHING_WITH_LOW_OXYGEN"), true);
  assert.equal(evaluateImmediateCriticalSafety({ vitals: { oxygen: 94 }, symptoms: [symptom] }).rules
    .some(({ id }) => id === "CRITICAL_BREATHING_WITH_LOW_OXYGEN"), false);
});

test("configured danger signs interrupt only when present", () => {
  assert.equal(evaluateImmediateCriticalSafety({ symptoms: [{ name: "seizure", present: true }] }).rules
    .some(({ id }) => id === "CRITICAL_RED_FLAG_SYMPTOM"), true);
  assert.equal(evaluateImmediateCriticalSafety({ symptoms: [{ name: "seizure", present: false }] }).active, false);
});

test("raw initial complaint and provisional findings are outside deterministic safety inputs", () => {
  const result = evaluateImmediateCriticalSafety({
    patient: { notes: "breathing difficulty and seizure" },
    initialComplaintContext: { findings: [{ id: "seizure", present: true, verified: false }] },
    vitals: { oxygen: 98 }, symptoms: [],
  });
  assert.equal(result.active, false);
});
