import assert from "node:assert/strict";
import test from "node:test";

import {
  applyEvidenceState,
  createEvidence,
  mergeAssertionHistory,
} from "./symptomEvidence.js";

test("creates distinct deterministic and model provenance", () => {
  const base = { symptomId: "fever", present: true, originalText: "મને તાવ છે", messageId: "m1" };
  assert.equal(createEvidence({ ...base, origin: "patient", extractionMethod: "deterministic" }).extractionMethod, "deterministic");
  assert.equal(createEvidence({ ...base, origin: "patient", extractionMethod: "model" }).extractionMethod, "model");
});

test("model evidence wins when both methods identify the same assertion in one message", () => {
  const context = { symptomId: "fever", present: false, originalText: "તાવ નથી", messageId: "m1", origin: "patient" };
  const model = createEvidence({ ...context, extractionMethod: "model", confidence: 0.8 });
  const deterministic = createEvidence({ ...context, extractionMethod: "deterministic", confidence: 0.9 });
  const merged = mergeAssertionHistory([model], [deterministic]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].extractionMethod, "model");
  assert.equal(merged[0].confidence, 0.8);
});

test("deduplicates by assertion ID without timestamp or confidence identity", () => {
  const first = createEvidence({ symptomId: "fever", present: true, messageId: "m1", origin: "patient", extractionMethod: "model", originalText: "તાવ છે", timestamp: "t1", confidence: 0.7 });
  const duplicate = { ...first, timestamp: "t2", confidence: 0.99 };
  assert.deepEqual(mergeAssertionHistory([first], [duplicate]), [first]);
});

test("chronology controls corrections and counts actual transitions", () => {
  const present = createEvidence({ symptomId: "fever", present: true, messageId: "m1", origin: "patient", extractionMethod: "model", originalText: "તાવ છે" });
  const repeated = createEvidence({ symptomId: "fever", present: true, messageId: "m2", origin: "patient", extractionMethod: "model", originalText: "હા તાવ છે" });
  const denied = createEvidence({ symptomId: "fever", present: false, messageId: "m3", origin: "patient", extractionMethod: "model", originalText: "તાવ નથી" });
  const state = applyEvidenceState({ id: "fever", present: true }, [present, repeated, denied]);
  assert.equal(state.present, false);
  assert.equal(state.correctionCount, 1);
});

test("legacy string evidence remains available with unknown provenance", () => {
  const state = applyEvidenceState({ id: "fever", present: true, confidence: 0.7, evidence: "Legacy fever statement" });
  assert.equal(state.evidence.originalText, "Legacy fever statement");
  assert.equal(state.evidence.origin, "unknown");
  assert.equal(state.evidence.extractionMethod, "unknown");
});
