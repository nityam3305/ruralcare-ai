import test from "node:test";
import assert from "node:assert/strict";
import { formatClinicalFieldName, formatClinicalTimestamp, formatClinicalValue, safeUxError } from "./uxMessages.js";

test("patient-visible errors never expose transport or provider details", () => {
  for (const area of ["history", "assessment", "activity", "staff", "clinical", "unknown"]) {
    assert.doesNotMatch(safeUxError(area), /HTTP|JSON|provider|ECONN|fetch|stack/i);
  }
});

test("stored clinical fields render as readable labels and values", () => {
  assert.equal(formatClinicalFieldName("heartRate"), "Heart rate");
  assert.equal(formatClinicalValue("heartRate", 88), "88 bpm");
  assert.equal(formatClinicalValue("oxygenSaturation", 97), "97%");
  assert.equal(formatClinicalValue("bloodPresent", false), "No");
  assert.equal(formatClinicalValue("attributes", { frequency: 3, bloodPresent: false }), "Frequency: 3 · Blood present: No");
});

test("invalid timestamps fail closed to a readable value", () => {
  assert.equal(formatClinicalTimestamp("not-a-date"), "Not recorded");
  assert.notEqual(formatClinicalTimestamp("2026-08-13T10:00:00.000Z"), "Not recorded");
});
