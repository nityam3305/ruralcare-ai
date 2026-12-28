import assert from "node:assert/strict";
import test from "node:test";

import {
  augmentWithDeterministicSymptoms,
  extractSymptoms,
} from "./symptomExtractor.js";
import { normalizeClinicalText } from "../utils/textNormalizer.js";

test("past breathing difficulty denied now remains denied in the evidence", () => {
  for (const patientMessage of ["सांस लेने में तकलीफ थी अब नहीं है", "saans leva ma taklif hati kale pan atyare nathi"]) {
    const symptom = extractSymptoms({ patientMessage }).extractedSymptoms.find((item) => item.id === "breathingDifficulty");
    assert.equal(symptom?.present, false, patientMessage);
    assert.equal(symptom?.temporalStatus, "historical", patientMessage);
    assert.equal(symptom?.evidence?.assertion, "denied", patientMessage);
    assert.equal(symptom?.assertionHistory.at(-1)?.assertion, "denied", patientMessage);
  }
});

const CASES = [
  {
    name: "formal Gujarati",
    input: "મને તાવ અને શ્વાસ લેવામાં તકલીફ છે.",
    expected: [["fever", true], ["breathingDifficulty", true]],
  },
  {
    name: "colloquial Gujarati spelling variations",
    input: "માથું દુખે છે ને ઉધરાસ આવે છે",
    expected: [["cough", true], ["headache", true]],
  },
  {
    name: "Romanized Gujarati",
    input: "mane taav che pan udhras nathi",
    expected: [["fever", true], ["cough", false]],
  },
  {
    name: "Gujarati-English mixed input",
    input: "મને fever છે but cough નથી",
    expected: [["fever", true], ["cough", false]],
  },
  {
    name: "Gujarati-Hindi mixed input",
    input: "મને તાવ છે लेकिन खांसी नहीं है",
    expected: [["fever", true], ["cough", false]],
  },
  {
    name: "multiple positive symptoms",
    input: "તાવ, ઉલટી અને ચક્કર આવે છે",
    expected: [["fever", true], ["vomiting", true], ["dizziness", true]],
  },
  {
    name: "per-clause Gujarati negation",
    input: "તાવ છે પણ ઉધરસ નથી",
    expected: [["fever", true], ["cough", false]],
  },
];

for (const { name, input, expected } of CASES) {
  test(`extracts ${name}`, () => {
    const actual = extractSymptoms({ patientMessage: input }).extractedSymptoms
      .map(({ id, present }) => [id, present]);
    assert.deepEqual(actual, expected);
  });
}

test("normalizes Unicode, Gujarati punctuation, whitespace, and numerals canonically", () => {
  const normalized = normalizeClinicalText("  મને\u200B  ૩ દિવસથી તાવ છે॥ ");
  assert.match(normalized, /3 days/);
  assert.match(normalized, /તાવ/);

  const [fever] = extractSymptoms({
    patientMessage: "મને ૩ દિવસથી તાવ છે",
  }).extractedSymptoms;
  assert.equal(fever.duration, "3 days");
});

test("deterministic matching never flips an explicit negative model assertion", () => {
  const [fever] = augmentWithDeterministicSymptoms({
    patientMessage: "મને તાવ છે",
    symptoms: [{
      id: "fever",
      name: "Fever",
      present: false,
      duration: null,
      severity: null,
      confidence: 0.82,
      attributes: { modelAssertion: true },
    }],
  });

  assert.equal(fever.present, false);
  assert.deepEqual(fever.attributes, { modelAssertion: true });
});
