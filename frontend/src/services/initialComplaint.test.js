import assert from "node:assert/strict";
import test from "node:test";
import { confirmComplaintFinding, createInitialComplaintContext, pendingComplaintFindings, rejectComplaintFinding } from "./initialComplaint.js";
import { mergeStructuredSymptoms } from "./symptomState.js";

test("initial multilingual complaint preserves exact text and starts provisional", () => {
  const context = createInitialComplaintContext({ notes: "  mane fever che bau time thi  ", language: "Gujarati" });
  assert.equal(context.originalText, "  mane fever che bau time thi  ");
  assert.equal(context.verified, false); assert.deepEqual(context.findings, []);
});

test("confirmed complaint finding deduplicates with the same later conversation symptom", () => {
  const evidence = { assertionId: "initial:fever:present", symptomId: "fever", assertion: "present", originalText: "fever", source: "initial-complaint" };
  const initial = { id: "fever", name: "Fever", present: true, assertionHistory: [evidence] };
  const later = { id: "fever", name: "Fever", present: true, assertionHistory: [{ ...evidence, assertionId: "conversation:fever:present", originalText: "I have fever" }] };
  const merged = mergeStructuredSymptoms([initial], [later]);
  assert.equal(merged.length, 1); assert.equal(merged[0].assertionHistory.length, 2);
});

test("complaint findings require explicit confirmation or rejection", () => {
  const context = { findings: [{ id: "fever", duration: null, verified: false, displayStatus: "needs-verification" }] };
  const confirmed = confirmComplaintFinding(context, "fever");
  assert.equal(confirmed.symptom.verified, true); assert.equal(confirmed.symptom.duration, null);
  assert.equal(pendingComplaintFindings(confirmed.context).length, 0);
  assert.equal(pendingComplaintFindings(rejectComplaintFinding(context, "fever")).length, 0);
});
