import assert from "node:assert/strict";
import test from "node:test";
import { calculateCriticalWarnings } from "./assessmentWarnings.js";
import { commitAllVitals, commitVital, editVital, emptyVitals, initializeVitalEntry } from "./vitalEntryState.js";

test("typing heart rate 100 never changes committed warning state at 1 or 10", () => {
  let raw = emptyVitals(); let committed = emptyVitals();
  for (const value of ["1", "10", "100"]) {
    raw = editVital(raw, "heartRate", value);
    assert.equal(calculateCriticalWarnings(committed).length, 0);
  }
  committed = commitVital(committed, raw, "heartRate");
  assert.equal(calculateCriticalWarnings(committed).length, 0);
});

test("committed heart rate 10 retains the existing critical warning", () => {
  const raw = editVital(emptyVitals(), "heartRate", "10");
  assert.equal(calculateCriticalWarnings(commitVital(emptyVitals(), raw, "heartRate"))[0].id, "CRITICAL_LOW_HEART_RATE");
});

test("typing oxygen 98 does not trigger at 9 but committed critical oxygen does", () => {
  let raw = editVital(emptyVitals(), "oxygen", "9"); const committed = emptyVitals();
  assert.equal(calculateCriticalWarnings(committed).length, 0);
  raw = editVital(raw, "oxygen", "98");
  assert.equal(calculateCriticalWarnings(commitVital(committed, raw, "oxygen")).length, 0);
  assert.equal(calculateCriticalWarnings(commitVital(committed, editVital(raw, "oxygen", "89"), "oxygen"))[0].id, "CRITICAL_LOW_OXYGEN");
});

test("Continue commits the last focused field and partial BP stays uncommitted", () => {
  const initial = initializeVitalEntry();
  const raw = editVital(editVital(initial.raw, "systolic", "8"), "heartRate", "100");
  assert.equal(calculateCriticalWarnings(initial.committed).length, 0);
  const final = commitAllVitals(raw);
  assert.equal(final.heartRate, "100"); assert.equal(final.systolic, "8");
  assert.equal(calculateCriticalWarnings(final).some(({ id }) => id === "CRITICAL_LOW_SYSTOLIC_BP"), true);
});

test("restored partial raw draft is not treated as committed clinical data", () => {
  const state = initializeVitalEntry({ raw: { oxygen: "9", heartRate: "10" }, committed: null });
  assert.equal(state.raw.oxygen, "9");
  assert.equal(calculateCriticalWarnings(state.committed).length, 0);
});
