import assert from "node:assert/strict";
import test from "node:test";

import {
  GENERAL_QUESTIONS,
  SYMPTOM_CATALOG,
  getLocalizedQuestion,
} from "./symptomCatalog.js";

const EXPECTED_FOLLOW_UPS = {
  fever: ["duration", "severity"],
  cough: ["duration", "type", "blood"],
  weakness: ["duration", "severity", "walkingDifficulty"],
  breathingDifficulty: ["duration", "severity", "atRest"],
  vomiting: ["duration", "frequency", "blood"],
  diarrhea: ["duration", "frequency", "blood"],
  chestPain: ["duration", "severity", "radiation"],
  headache: ["duration", "severity", "suddenOnset"],
  dizziness: ["duration", "fainting"],
  abdominalPain: ["duration", "severity", "location"],
};

test("core Gujarati question templates are complete without changing clinical keys", () => {
  assert.deepEqual(Object.keys(SYMPTOM_CATALOG), Object.keys(EXPECTED_FOLLOW_UPS));

  let followUpCount = 0;
  for (const [symptomId, expectedFields] of Object.entries(EXPECTED_FOLLOW_UPS)) {
    const entry = SYMPTOM_CATALOG[symptomId];
    assert.equal(entry.id, symptomId);
    assert.deepEqual(entry.followUps.map(({ field }) => field), expectedFields);
    for (const followUp of entry.followUps) {
      assert.ok(followUp.question.trim(), `${symptomId}:${followUp.field} needs canonical English`);
      assert.ok(followUp.translations?.Gujarati?.trim(), `${symptomId}:${followUp.field} needs Gujarati`);
      assert.equal(getLocalizedQuestion(followUp, "English"), followUp.question.trim());
      assert.equal(getLocalizedQuestion(followUp, "Gujarati"), followUp.translations.Gujarati.trim());
      followUpCount += 1;
    }
  }

  assert.equal(followUpCount, 28);
  assert.deepEqual(GENERAL_QUESTIONS.map(({ key }) => key), ["general:additionalSymptoms"]);
  assert.ok(GENERAL_QUESTIONS[0].translations.Gujarati.trim());
});

test("natural Gujarati GI questions retain duration, frequency, and blood intent", () => {
  const [duration, frequency, blood] = SYMPTOM_CATALOG.diarrhea.followUps;
  assert.match(duration.translations.Gujarati, /ઝાડા/);
  assert.match(duration.translations.Gujarati, /કેટલા સમયથી/);
  assert.match(frequency.translations.Gujarati, /ઝાડા/);
  assert.match(frequency.translations.Gujarati, /કેટલી વાર/);
  assert.match(blood.translations.Gujarati, /ઝાડામાં/);
  assert.match(blood.translations.Gujarati, /લોહી/);
});

test("Gujarati severity questions retain all three canonical choices", () => {
  for (const entry of Object.values(SYMPTOM_CATALOG)) {
    const severity = entry.followUps.find(({ field }) => field === "severity");
    if (!severity) continue;
    assert.match(severity.translations.Gujarati, /થોડ|હળવ/);
    assert.match(severity.translations.Gujarati, /મધ્યમ/);
    assert.match(severity.translations.Gujarati, /વધારે|સખત/);
  }
});
