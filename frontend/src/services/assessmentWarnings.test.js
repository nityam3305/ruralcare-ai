import assert from "node:assert/strict";
import test from "node:test";

import { calculateWarnings } from "./assessmentWarnings.js";

const emptyVitals = {
  oxygen: "",
  temperature: "",
  heartRate: "",
  respiratoryRate: "",
};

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
