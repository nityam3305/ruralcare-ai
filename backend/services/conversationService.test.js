import assert from "node:assert/strict";
import test from "node:test";

import {
  createConversationFallback,
  correctPresentPerfectTranslation,
  generateConversationTurn,
  generateDevelopmentInterpreterTurn,
} from "./conversationService.js";
import {
  CONVERSATIONAL_INTERPRETER_DEVELOPMENT_CONFIG,
  CONVERSATIONAL_INTERPRETER_OFFLINE_CONFIG,
  resolveDevelopmentInterpreterEnabled,
} from "../config/constants.js";
import { validateInterpreterOutput } from "./conversationalInterpreter.js";

test("approximate duration and informal affirmation progress to urgent review", async () => {
  let conversation = [{ role: "assistant", content: "How long have you had the headache?", questionKey: "symptom:headache:duration" }];
  const first = await createConversationFallback({ patient: { language: "English" }, language: "English",
    patientMessage: "i dont quite remember but its been like that for a few days", conversation,
    existingSymptoms: [{ id: "headache", present: true, duration: null, severity: "severe", attributes: {} }] });
  assert.equal(first.symptoms[0].duration, "a few days");
  assert.equal(first.questionKey, "symptom:headache:suddenOnset");
  conversation = [...conversation, { role: "patient", content: "a few days" },
    { role: "assistant", content: first.assistantMessage, questionKey: first.questionKey }];
  const second = await createConversationFallback({ patient: { language: "English" }, language: "English",
    patientMessage: "yeah", conversation, existingSymptoms: first.symptoms });
  assert.equal(second.symptoms[0].attributes.suddenOnset, true);
  assert.equal(second.redFlags.highestLevel, "critical");
  assert.equal(second.questionKey, null);
  assert.match(second.assistantMessageEnglish, /nurse/i);
});

test("denied sudden onset does not trigger the sudden severe headache flag", async () => {
  const result = await createConversationFallback({ patient: { language: "English" }, language: "English",
    patientMessage: "no", conversation: [{ role: "assistant", content: "Did the headache begin suddenly?", questionKey: "symptom:headache:suddenOnset" }],
    existingSymptoms: [{ id: "headache", present: true, duration: "a few days", severity: "severe", attributes: {} }] });
  assert.equal(result.symptoms[0].attributes.suddenOnset, false);
  assert.equal(result.redFlags.flags.some((flag) => flag.code === "sudden-severe-headache"), false);
});

test("a patient asking why receives a clear explanation and the current question", async () => {
  const result = await createConversationFallback({
    patient: { language: "English" }, language: "English", patientMessage: "Why are you asking?",
    existingSymptoms: [{ id: "headache", present: true, duration: null, severity: null, attributes: {} }],
    conversation: [{ role: "assistant", content: "How long have you had the headache?", questionKey: "symptom:headache:duration" }],
  });
  assert.match(result.assistantMessage, /helps the nurse understand your symptoms/i);
  assert.match(result.assistantMessage, /how long/i);
  assert.equal(result.questionKey, "symptom:headache:duration");
  assert.equal(result.symptoms.find((symptom) => symptom.id === "headache")?.duration, null);
});

test("an unrecognized follow-up answer can still reach full symptom interpretation", async () => {
  const calls = [];
  const result = await generateConversationTurn({
    patient: { language: "English" }, language: "English", patientMessage: "Food keeps coming back up",
    existingSymptoms: [{ id: "headache", present: true, duration: "2 days", severity: null, attributes: {} }],
    conversation: [{ role: "assistant", content: "How severe is your headache?", questionKey: "symptom:headache:severity" }],
  }, {
    translationCall: async () => ({ success: false }),
    providerGenerator: async ({ prompt }) => {
      calls.push(prompt);
      if (calls.length === 1) return { text: JSON.stringify({ recognized: false, value: null, confidence: 0 }) };
      return { provider: "mock", model: "mock", text: JSON.stringify({
        detectedLanguage: "English", patientReplyEnglish: "Food keeps coming back up",
        symptoms: [{ id: "vomiting", present: true, duration: null, severity: null, confidence: 0.9, attributes: {} }],
        answeredInformation: [], conversationComplete: false, confidence: 0.9,
      }) };
    },
  });
  assert.equal(calls.length, 2);
  assert.equal(result.symptoms.find((symptom) => symptom.id === "vomiting")?.present, true);
  assert.equal(result.symptoms.find((symptom) => symptom.id === "headache")?.severity, null);
});

test("development interpreter integration defaults to disabled", () => {
  assert.equal(CONVERSATIONAL_INTERPRETER_DEVELOPMENT_CONFIG.enabled, false);
  assert.equal(CONVERSATIONAL_INTERPRETER_OFFLINE_CONFIG.enabled, false);
});

test("critical safety preflight interrupts every controller path without provider calls", async () => {
  const input = {
    patient: { language: "Gujarati" },
    vitals: { oxygen: 89 },
    patientMessage: "ચાલુ રાખો",
    conversation: [],
    existingSymptoms: [],
  };
  let productionCalls = 0;
  let interpreterCalls = 0;
  let fallbackCalls = 0;
  const results = await Promise.all([
    generateConversationTurn(input, { providerGenerator: async () => { productionCalls += 1; throw new Error("must not run"); } }),
    generateDevelopmentInterpreterTurn(input, { interpreterCall: async () => { interpreterCalls += 1; throw new Error("must not run"); } }),
    createConversationFallback(input).then((result) => { fallbackCalls += 0; return result; }),
  ]);
  assert.equal(productionCalls + interpreterCalls + fallbackCalls, 0);
  for (const result of results) {
    assert.equal(result.conversationComplete, false);
    assert.equal(result.safetyInterrupted, true);
    assert.equal(result.interruptionReason, "critical_safety_trigger");
    assert.equal(result.questionKey, null);
    assert.equal(result.questionType, null);
    assert.equal(result.safety.primaryRule.id, "CRITICAL_LOW_OXYGEN");
  }
});

test("denied configured danger sign does not interrupt", async () => {
  const result = await createConversationFallback({
    patientMessage: "chest pain is not present",
    existingSymptoms: [{ id: "chestPain", name: "chest pain", present: false }],
  });
  assert.notEqual(result.safetyInterrupted, true);
});

test("development interpreter requires both opt-in flags in production", () => {
  const enabled = (nodeEnv, developmentEnabled, remoteDemoEnabled) =>
    resolveDevelopmentInterpreterEnabled({ nodeEnv, developmentEnabled, remoteDemoEnabled });

  assert.equal(enabled("development", undefined, undefined), false);
  assert.equal(enabled("development", "false", "true"), false);
  assert.equal(enabled("development", "true", undefined), true);
  assert.equal(enabled("test", "TRUE", "false"), true);

  assert.equal(enabled("production", undefined, undefined), false);
  assert.equal(enabled("production", "false", "false"), false);
  assert.equal(enabled("production", "false", "true"), false);
  assert.equal(enabled("production", "true", undefined), false);
  assert.equal(enabled("production", "true", "false"), false);
  assert.equal(enabled("production", "true", "true"), true);
  assert.equal(enabled("production", " TRUE ", " TrUe "), true);
});

function v2Interpretation(overrides = {}) {
  return {
    schemaVersion: 2,
    detectedLanguage: "Gujarati",
    englishMeaning: "Patient information.",
    interactionType: "new_information",
    interactionSignals: {
      answer: false, newInformation: true, correction: false, denial: false,
      patientQuestion: false, confusion: false, questionEcho: false,
      refusal: false, unknown: false,
    },
    questionReference: { questionKey: null, isEcho: false, answersQuestion: false },
    questionAnswer: null,
    symptomAssertions: [],
    corrections: [],
    unmappedFindings: [],
    reply: { gujarati: "મોડેલ જવાબ વપરાશમાં ન લેવો.", english: "Do not display this model reply." },
    needsClarification: false,
    confidence: 0.95,
    ...overrides,
  };
}

function v3Interpretation(overrides = {}) {
  return {
    schemaVersion: 3, detectedLanguage: "Gujarati", englishMeaning: "Patient information.",
    suggestedDialogueAction: "acknowledge_and_continue", suggestedQuestionKey: null,
    interactionSignals: { answer: false, newInformation: true, correction: false, denial: false,
      patientQuestion: false, confusion: false, questionEcho: false, refusal: false, unknown: false },
    questionReference: { questionKey: null, isEcho: false, answersQuestion: false },
    questionAnswer: null, patientQuestion: null, symptomAssertions: [], corrections: [],
    unmappedFindings: [], acknowledgementIntent: { type: "information_noted", evidenceText: null },
    needsClarification: false, confidence: 0.9, ...overrides,
  };
}

function developmentInput(patientMessage, {
  conversation = [], existingSymptoms = [], vitals = {},
} = {}) {
  return {
    patient: { language: "Gujarati" }, language: "Gujarati", patientMessage,
    conversation: [...conversation, {
      role: "patient", content: patientMessage, id: `patient-${conversation.length + 1}`,
      timestamp: "2026-08-08T10:00:00.000Z",
    }],
    existingSymptoms, vitals,
  };
}

async function developmentTurn(input, interpretation, extra = {}) {
  let calls = 0;
  const result = await generateDevelopmentInterpreterTurn(input, {
    interpreterCall: async () => {
      calls += 1;
      return { interpretation: structuredClone(interpretation), provider: "mock", model: "mock-v2" };
    },
    fallbackGenerator: async () => ({ fallback: true }),
    ...extra,
  });
  return { result, calls };
}

function fallbackTurn(patientMessage, { existingSymptoms = [], messageId = "message-1", timestamp = "2026-08-04T10:00:00.000Z" } = {}) {
  return createConversationFallback({
    patient: { language: "Gujarati" },
    language: "Gujarati",
    patientMessage,
    conversation: [{ role: "patient", content: patientMessage, id: messageId, timestamp }],
    existingSymptoms,
    vitals: {},
  });
}

test("deterministic Gujarati fallback returns stable fever ID and duration question", async () => {
  const result = await fallbackTurn("મને તાવ છે");

  assert.deepEqual(
    result.symptoms.map(({ id, present }) => ({ id, present })),
    [{ id: "fever", present: true }],
  );
  assert.equal(result.questionKey, "symptom:fever:duration");
  assert.equal(result.symptoms[0].evidence.assertionId, "message-1:fever:present");
  assert.equal(result.symptoms[0].evidence.extractionMethod, "deterministic");
});

test("deterministic Gujarati fallback preserves per-clause fever and cough assertions", async () => {
  const result = await fallbackTurn("તાવ છે પણ ઉધરસ નથી");
  const assertions = Object.fromEntries(
    result.symptoms.map(({ id, present }) => [id, present]),
  );

  assert.equal(assertions.fever, true);
  assert.equal(assertions.cough, false);
  assert.equal(result.questionKey, "symptom:fever:duration");
});

test("Gujarati corrections append evidence and update state in both directions", async () => {
  const initial = await fallbackTurn("મને તાવ છે");
  const denied = await fallbackTurn("હવે તાવ નથી", {
    existingSymptoms: initial.symptoms,
    messageId: "message-2",
    timestamp: "2026-08-04T10:01:00.000Z",
  });
  assert.equal(denied.symptoms[0].present, false);
  assert.equal(denied.symptoms[0].correctionCount, 1);

  const presentAgain = await fallbackTurn("હવે ફરી તાવ છે", {
    existingSymptoms: denied.symptoms,
    messageId: "message-3",
    timestamp: "2026-08-04T10:02:00.000Z",
  });
  assert.equal(presentAgain.symptoms[0].present, true);
  assert.equal(presentAgain.symptoms[0].assertionHistory.length, 3);
  assert.equal(presentAgain.symptoms[0].correctionCount, 2);
});

test("later vomiting answers cannot reopen resolved headache fields", async () => {
  const headache = {
    id: "headache", name: "Headache", present: true, duration: "2 months", severity: "mild",
    attributes: { suddenOnset: false }, onset: "gradual", progression: "stable",
    confidence: 0.9, assertionHistory: [],
  };
  const diarrhea = {
    id: "diarrhea", name: "Diarrhea", present: true, duration: "2 days", severity: null,
    attributes: { frequency: 4, blood: false }, confidence: 0.9, assertionHistory: [],
  };
  let state = {
    patientTurns: 0,
    conversation: [{ role: "assistant", content: "Any new symptoms?", questionKey: "general:additionalSymptoms" }],
    symptoms: [headache, diarrhea],
  };

  state = await transcriptTurn(state, "ha lohi ni ulti thay che ane jhaada pan che");
  assert.equal(state.result.questionKey, "symptom:vomiting:duration");
  state = await transcriptTurn(state, "2 days");
  assert.equal(state.result.questionKey, "symptom:vomiting:frequency");
  state = await transcriptTurn(state, "3 times");
  assert.equal(state.result.questionKey, "symptom:vomiting:blood");
  state = await transcriptTurn(state, "yes");

  const retainedHeadache = symptomById(state, "headache");
  assert.equal(retainedHeadache.duration, "2 months");
  assert.equal(retainedHeadache.severity, "mild");
  assert.equal(retainedHeadache.attributes.suddenOnset, false);
  assert.equal(retainedHeadache.onset, "gradual");
  assert.equal(retainedHeadache.progression, "stable");
  assert.equal(symptomById(state, "vomiting").attributes.frequency, 3);
  assert.equal(symptomById(state, "vomiting").attributes.blood, true);
  assert.notEqual(state.result.questionKey, "symptom:headache:severity");
  assert.notEqual(state.result.questionKey, "symptom:headache:suddenOnset");
});

async function transcriptTurn(state, content) {
  const messageId = `patient-${state.patientTurns + 1}`;
  const patientMessage = { role: "patient", content, id: messageId, timestamp: `2026-08-05T10:0${state.patientTurns}:00.000Z` };
  const conversation = [...state.conversation, patientMessage];
  const result = await createConversationFallback({
    patient: { language: "Gujarati" },
    language: "Gujarati",
    patientMessage: content,
    conversation,
    existingSymptoms: state.symptoms,
    vitals: {},
  });
  const assistant = {
    role: "assistant",
    content: result.assistantMessage,
    questionKey: result.questionKey,
    questionType: result.questionType,
  };
  return {
    patientTurns: state.patientTurns + 1,
    conversation: [...conversation, assistant],
    symptoms: result.symptoms,
    result,
  };
}

async function productionTranscriptTurn(state, content, providerGenerator = null) {
  const patientMessage = {
    role: "patient",
    content,
    id: `phase-3a-patient-${state.patientTurns + 1}`,
    timestamp: `2026-08-08T12:${String(state.patientTurns).padStart(2, "0")}:00.000Z`,
  };
  const conversation = [...state.conversation, patientMessage];
  const result = await generateConversationTurn({
    patient: { language: "Gujarati" },
    language: "Gujarati",
    patientMessage: content,
    conversation,
    existingSymptoms: state.symptoms,
    vitals: {},
  }, {
    providerGenerator: providerGenerator || (async () => {
      const error = new Error("deterministic Phase 3A test provider unavailable");
      error.providerErrors = { test: "unavailable" };
      throw error;
    }),
  });
  const assistant = {
    role: "assistant",
    content: result.assistantMessage,
    questionKey: result.questionKey,
    questionType: result.questionType,
  };
  return {
    patientTurns: state.patientTurns + 1,
    conversation: [...conversation, assistant],
    symptoms: result.symptoms,
    result,
  };
}

function phase3aState() {
  return { patientTurns: 0, conversation: [], symptoms: [] };
}

function symptomById(state, id) {
  return state.symptoms.find((symptom) => symptom.id === id);
}

test("Phase 3A production entry accepts vomiting frequency as bare 2", async () => {
  let state = phase3aState();
  state = await productionTranscriptTurn(state, "મને ઉલ્ટી થાય છે");
  assert.equal(symptomById(state, "vomiting")?.present, true);
  assert.equal(state.result.questionKey, "symptom:vomiting:duration");

  state = await productionTranscriptTurn(state, "બે દિવસથી");
  assert.equal(symptomById(state, "vomiting")?.duration, "2 days");
  assert.equal(state.result.questionKey, "symptom:vomiting:frequency");

  state = await productionTranscriptTurn(state, "2");
  assert.equal(symptomById(state, "vomiting")?.attributes.frequency, 2);
  assert.equal(state.result.questionKey, "symptom:vomiting:blood");

  state = await productionTranscriptTurn(state, "નથી");
  assert.equal(symptomById(state, "vomiting")?.attributes.blood, false);
  assert.equal(state.result.questionKey, "general:additionalSymptoms");
});

test("production entry resolves Romanized fever duration and severity without reopening duration", async () => {
  for (const severity of ["vadhare", "vadhaare"]) {
    let state = phase3aState();
    state = await productionTranscriptTurn(state, "mane fever che bau time thi");
    assert.equal(symptomById(state, "fever")?.present, true);
    assert.equal(state.result.questionKey, "symptom:fever:duration");
    state = await productionTranscriptTurn(state, "2-3 divas");
    assert.equal(symptomById(state, "fever")?.duration, "2-3 days");
    assert.equal(state.result.questionKey, "symptom:fever:severity");
    state = await productionTranscriptTurn(state, severity);
    assert.equal(symptomById(state, "fever")?.duration, "2-3 days");
    assert.equal(symptomById(state, "fever")?.severity, "severe");
    assert.notEqual(state.result.questionKey, "symptom:fever:duration");
    assert.equal(state.symptoms.filter(({ id }) => id === "fever").length, 1);
  }
});

test("invalid Romanized severity repair preserves resolved fever duration", async () => {
  let state = phase3aState();
  state = await productionTranscriptTurn(state, "mane fever che bau time thi");
  state = await productionTranscriptTurn(state, "be tran divas");
  assert.equal(symptomById(state, "fever")?.duration, "2-3 days");
  assert.equal(state.result.questionKey, "symptom:fever:severity");
  state = await productionTranscriptTurn(state, "samaj nathi");
  assert.equal(symptomById(state, "fever")?.duration, "2-3 days");
  assert.equal(symptomById(state, "fever")?.severity, null);
  assert.equal(state.result.questionKey, "symptom:fever:severity");
});

test("production entry accepts contextual diarrhea frequency on the first attempt", async () => {
  for (const [answer, expected] of [["6 vaar", 6],
    ["4-5 vaar", { type: "range", min: 4, max: 5, unit: "times_per_day" }],
    ["5 thi 6 vaar", { type: "range", min: 5, max: 6, unit: "times_per_day" }]]) {
    let state = phase3aState();
    state = await productionTranscriptTurn(state, "ha jhada che");
    assert.equal(symptomById(state, "diarrhea")?.present, true);
    assert.equal(state.result.questionKey, "symptom:diarrhea:duration");
    state = await productionTranscriptTurn(state, "2 divas thi");
    assert.equal(symptomById(state, "diarrhea")?.duration, "2 days");
    assert.equal(state.result.questionKey, "symptom:diarrhea:frequency");
    state = await productionTranscriptTurn(state, answer);
    assert.deepEqual(symptomById(state, "diarrhea")?.attributes.frequency, expected);
    assert.notEqual(state.result.questionKey, "symptom:diarrhea:frequency");
  }
});

test("ongoing present findings correct past-only deterministic display meaning", () => {
  assert.equal(correctPresentPerfectTranslation({
    translation: "I had a fever for a long time",
    patientText: "mane fever che bau time thi",
    symptoms: [{ id: "fever", present: true }],
  }), "I have had a fever for a long time.");
  assert.equal(correctPresentPerfectTranslation({
    translation: "I had a fever for a long time",
    patientText: "fever was present for a long time",
    symptoms: [{ id: "fever", present: false }],
  }), "I had a fever for a long time");
});

test("exact multilingual contextual flow advances monotonically through two new symptoms", async () => {
  let state = phase3aState();
  state = await productionTranscriptTurn(state, "mane fever che bau time thi");
  assert.equal(state.result.questionKey, "symptom:fever:duration");
  state = await productionTranscriptTurn(state, "3 divas thi");
  assert.equal(symptomById(state, "fever")?.duration, "3 days");
  assert.equal(state.result.questionKey, "symptom:fever:severity");
  state = await productionTranscriptTurn(state, "thodo");
  assert.equal(symptomById(state, "fever")?.severity, "mild");
  assert.equal(state.result.questionKey, "general:additionalSymptoms");
  state = await productionTranscriptTurn(state, "ha jhada che ane pet ma dukhe che", async () => ({
    provider: "mock-groq", model: "mock-semantic", text: JSON.stringify({
      detectedLanguage: "Romanized Gujarati",
      patientReplyEnglish: "Yes, I have diarrhea and abdominal pain.",
      symptoms: [
        { id: "diarrhea", present: true, duration: null, severity: null, confidence: 0.97, attributes: {} },
        { id: "abdominalPain", present: true, duration: null, severity: null, confidence: 0.96, attributes: {} },
      ], answeredInformation: [], conversationComplete: false, confidence: 0.96,
    }),
  }));
  assert.equal(symptomById(state, "diarrhea")?.present, true);
  assert.equal(symptomById(state, "abdominalPain")?.present, true);
  assert.equal(state.result.questionKey, "symptom:diarrhea:duration");
  state = await productionTranscriptTurn(state, "3 divas thi");
  assert.equal(symptomById(state, "diarrhea")?.duration, "3 days");
  assert.equal(state.result.questionKey, "symptom:diarrhea:frequency");
  state = await productionTranscriptTurn(state, "5 thi 6 vaar");
  assert.deepEqual(symptomById(state, "diarrhea")?.attributes.frequency,
    { type: "range", min: 5, max: 6, unit: "times_per_day" });
  assert.notEqual(state.result.questionKey, "symptom:diarrhea:duration");
  assert.notEqual(state.result.questionKey, "symptom:diarrhea:frequency");
  assert.equal(state.result.questionKey, "symptom:diarrhea:blood");
  state = await productionTranscriptTurn(state, "ha");
  assert.equal(symptomById(state, "diarrhea")?.attributes.blood, true);
  assert.deepEqual(symptomById(state, "diarrhea")?.attributes.frequency,
    { type: "range", min: 5, max: 6, unit: "times_per_day" });
  assert.notEqual(state.result.questionKey, "symptom:diarrhea:frequency");
  assert.notEqual(state.result.questionKey, "symptom:diarrhea:blood");
  for (let guard = 0; state.result.questionKey !== "general:additionalSymptoms" && guard < 6; guard += 1) {
    const field = state.result.questionKey?.split(":").at(-1);
    state = await productionTranscriptTurn(state, field === "duration" ? "2 days" : "mild");
  }
  assert.equal(state.result.questionKey, "general:additionalSymptoms");
  state = await productionTranscriptTurn(state, "na");
  assert.equal(state.result.conversationComplete, true);
  assert.equal(state.result.questionKey, null);
  assert.equal(symptomById(state, "diarrhea")?.attributes.blood, true);
  assert.deepEqual(symptomById(state, "diarrhea")?.attributes.frequency,
    { type: "range", min: 5, max: 6, unit: "times_per_day" });
});

test("free-form severity reaches provider-first interpretation after bounded duration clarification", async () => {
  let state = phase3aState();
  state = await productionTranscriptTurn(state, "mane headache che");
  assert.equal(state.result.questionKey, "symptom:headache:duration");

  let vagueProviderCalls = 0;
  state = await productionTranscriptTurn(state, "exact samay yaad nathi", async () => {
    vagueProviderCalls += 1;
    return { provider: "mock-groq", model: "semantic-test",
      text: JSON.stringify({ recognized: false, value: null, confidence: 0 }) };
  });
  assert.equal(vagueProviderCalls, 2);
  assert.equal(state.result.questionKey, "symptom:headache:duration");

  state = await productionTranscriptTurn(state, "2 months");
  assert.equal(symptomById(state, "headache")?.duration, "2 months");
  assert.equal(state.result.questionKey, "symptom:headache:severity");

  let severityProviderCalls = 0;
  state = await productionTranscriptTurn(state, "sakhat", async ({ prompt }) => {
    severityProviderCalls += 1;
    assert.match(prompt, /symptom:headache:severity/);
    assert.match(prompt, /Headache/);
    assert.match(prompt, /Romanized|Gujarati/);
    return { provider: "mock-groq", model: "semantic-test",
      text: JSON.stringify({ recognized: true, value: "severe", confidence: 0.94 }) };
  });
  assert.equal(severityProviderCalls, 1);
  assert.equal(symptomById(state, "headache")?.severity, "severe");
  assert.notEqual(state.result.questionKey, "symptom:headache:severity");
  assert.equal(state.result.metadata.contextualInterpretation.interpretationSource, "provider");
  assert.equal(state.result.metadata.contextualInterpretation.providerAttempted, true);
  assert.equal(state.result.metadata.contextualInterpretation.providerSucceeded, true);
  assert.equal(state.result.metadata.contextualInterpretation.providerFailureCategory, null);
  assert.equal(state.result.metadata.contextualInterpretation.provider, "mock-groq");
  assert.equal(state.result.metadata.contextualInterpretation.model, "semantic-test");
});

test("contextual provider failure is classified safely without hiding deterministic fallback", async () => {
  const result = await generateConversationTurn({
    patient: { language: "English" }, language: "English", patientMessage: "unseen intensity wording",
    conversation: [{ role: "assistant", content: "Is the headache mild, moderate, or severe?",
      questionKey: "symptom:headache:severity" }],
    existingSymptoms: [{ id: "headache", name: "Headache", present: true, duration: "2 months", severity: null }],
  }, { providerGenerator: async () => {
    const error = new Error("All configured AI providers failed.");
    error.providerErrors = { groq: "Request timed out.", ollama: "Connection unavailable." };
    throw error;
  } });
  assert.equal(result.metadata.contextualInterpretation.interpretationSource, "fallback");
  assert.equal(result.metadata.contextualInterpretation.providerAttempted, true);
  assert.equal(result.metadata.contextualInterpretation.providerSucceeded, false);
  assert.equal(result.metadata.contextualInterpretation.providerFailureCategory, "timeout");
  assert.equal(result.questionKey, "symptom:headache:severity");
});

test("optional translation reaches contextual interpretation without replacing raw evidence", async () => {
  let providerPrompt = "";
  const result = await generateConversationTurn({
    patient: { language: "Romanized Gujarati" }, language: "Romanized Gujarati",
    patientMessage: "unseen original wording",
    conversation: [{ role: "assistant", content: "Is the headache mild, moderate, or severe?",
      questionKey: "symptom:headache:severity" }],
    existingSymptoms: [{ id: "headache", name: "Headache", present: true, duration: "2 months", severity: null }],
  }, {
    translationCall: async ({ text }) => ({ success: true, originalText: text,
      translatedText: "high intensity", sourceLanguage: null, targetLanguage: "en",
      detectedLanguage: "gu", provider: "google-translate", latencyMs: 4,
      translationTrusted: true }),
    providerGenerator: async ({ prompt }) => {
      providerPrompt = prompt;
      return { provider: "mock-groq", model: "semantic-test",
        text: JSON.stringify({ recognized: true, value: "severe", confidence: 0.93 }) };
    },
  });
  assert.match(providerPrompt, /unseen original wording/);
  assert.match(providerPrompt, /high intensity/);
  assert.equal(result.symptoms.find(({ id }) => id === "headache")?.severity, "severe");
  assert.equal(result.metadata.contextualInterpretation.patientTranslation.translationSucceeded, true);
});

test("untrusted machine translation cannot override raw contextual semantics", async () => {
  let providerPrompt = "";
  const rawAnswer = "unseen romanized severity response";
  const result = await generateConversationTurn({
    patient: { language: "Romanized Gujarati" }, language: "Romanized Gujarati",
    patientMessage: rawAnswer,
    conversation: [{ role: "assistant", content: "Is the headache mild, moderate, or severe?",
      questionKey: "symptom:headache:severity" }],
    existingSymptoms: [{ id: "headache", name: "Headache", present: true, duration: "2 months", severity: null }],
  }, {
    translationCall: async () => ({ success: true, originalText: rawAnswer,
      translatedText: "incorrect unrelated mild meaning", sourceLanguage: "gu", targetLanguage: "en",
      detectedLanguage: "haw", provider: "google-translate", latencyMs: 3,
      translationTrusted: false }),
    providerGenerator: async ({ prompt }) => {
      providerPrompt = prompt;
      return { provider: "mock-groq", model: "semantic-test",
        text: JSON.stringify({ recognized: true, value: "severe", confidence: 0.93 }) };
    },
  });
  assert.match(providerPrompt, /unseen romanized severity response/);
  assert.doesNotMatch(providerPrompt, /incorrect unrelated mild meaning/);
  assert.equal(result.symptoms.find(({ id }) => id === "headache")?.severity, "severe");
  assert.equal(result.metadata.contextualInterpretation.patientTranslation.translationTrusted, false);
});

test("translation failure cannot block conversation and critical preflight makes zero translation calls", async () => {
  let failedCalls = 0;
  const fallback = await generateConversationTurn({
    patient: { language: "English" }, language: "English", patientMessage: "2 months",
    conversation: [{ role: "assistant", content: "How long?", questionKey: "symptom:headache:duration" }],
    existingSymptoms: [{ id: "headache", name: "Headache", present: true, duration: null }],
  }, { translationCall: async ({ text }) => { failedCalls += 1; return { success: false,
    originalText: text, translatedText: null, provider: "google-translate", failureCategory: "timeout", latencyMs: 3 }; } });
  assert.equal(failedCalls, 1);
  assert.equal(fallback.symptoms.find(({ id }) => id === "headache")?.duration, "2 months");

  let criticalTranslationCalls = 0;
  const critical = await generateConversationTurn({ patientMessage: "continue", language: "English",
    patient: { language: "English" }, vitals: { oxygen: 89 }, conversation: [], existingSymptoms: [] },
  { translationCall: async () => { criticalTranslationCalls += 1; throw new Error("must not run"); } });
  assert.equal(criticalTranslationCalls, 0);
  assert.equal(critical.safetyInterrupted, true);
});

test("Phase 3A production entry does not treat a bare number as the wrong question type", async () => {
  let state = phase3aState();
  state = await productionTranscriptTurn(state, "મને ઉલ્ટી થાય છે");
  assert.equal(state.result.questionKey, "symptom:vomiting:duration");
  state = await productionTranscriptTurn(state, "2");
  assert.equal(symptomById(state, "vomiting")?.duration, null);
  assert.equal(symptomById(state, "vomiting")?.attributes.frequency, undefined);
  assert.equal(state.result.questionKey, "symptom:vomiting:duration");
});

test("Phase 3A production entry accepts vomiting frequency as બે વખત", async () => {
  let state = phase3aState();
  state = await productionTranscriptTurn(state, "મને ઉલ્ટી થાય છે");
  assert.equal(state.result.questionKey, "symptom:vomiting:duration");
  state = await productionTranscriptTurn(state, "બે દિવસથી");
  assert.equal(state.result.questionKey, "symptom:vomiting:frequency");
  state = await productionTranscriptTurn(state, "બે વખત");
  assert.equal(symptomById(state, "vomiting")?.attributes.frequency, 2);
  assert.equal(state.result.questionKey, "symptom:vomiting:blood");
});

async function vomitingAtFrequencyQuestion() {
  let state = phase3aState();
  state = await productionTranscriptTurn(state, "મને ઉલટી થાય છે");
  assert.equal(state.result.questionKey, "symptom:vomiting:duration");
  state = await productionTranscriptTurn(state, "બે દિવસથી");
  assert.equal(state.result.questionKey, "symptom:vomiting:frequency");
  return state;
}

test("production entry stores qualitative vomiting frequency and advances", async () => {
  for (const [patientText, expected] of [
    ["બહુ વાર", "many"],
    ["ઓછી વાર", "few"],
    ["bau vaar", "many"],
  ]) {
    let state = await vomitingAtFrequencyQuestion();
    state = await productionTranscriptTurn(state, patientText);
    assert.equal(symptomById(state, "vomiting")?.attributes.frequency, expected, patientText);
    assert.equal(state.result.questionKey, "symptom:vomiting:blood", patientText);
    assert.equal(state.conversation.at(-2).content, patientText);
  }
});

test("invalid severity wording remains invalid for frequency with bounded clarification", async () => {
  let state = await vomitingAtFrequencyQuestion();
  state = await productionTranscriptTurn(state, "સખત");
  assert.equal(symptomById(state, "vomiting")?.attributes.frequency, undefined);
  assert.equal(state.result.questionKey, "symptom:vomiting:frequency");
});

test("qualitative frequency wording cannot answer a duration question", async () => {
  let state = phase3aState();
  state = await productionTranscriptTurn(state, "મને ઉલટી થાય છે");
  assert.equal(state.result.questionKey, "symptom:vomiting:duration");
  state = await productionTranscriptTurn(state, "બહુ વાર");
  const vomiting = symptomById(state, "vomiting");
  assert.equal(vomiting?.duration, null);
  assert.equal(vomiting?.attributes.frequency, undefined);
  assert.equal(state.result.questionKey, "symptom:vomiting:duration");
});

test("development v3 rescue stores the same qualitative frequency with exact evidence", async () => {
  const question = { role: "assistant", content: "કેટલી વાર ઉલટી થઈ?", questionKey: "symptom:vomiting:frequency" };
  let capturedAnswer;
  const patientText = "ઓછી વાર";
  const result = await generateDevelopmentInterpreterTurn(developmentInput(patientText, {
    conversation: [question], existingSymptoms: [
      { id: "vomiting", present: true, duration: "2 days", severity: null, attributes: {} },
    ],
  }), {
    interpreterCall: async ({ input }) => {
      capturedAnswer = structuredClone(input.deterministicAnswer);
      return { interpretation: v3Interpretation(), provider: "mock", model: "mock-v3" };
    },
    fallbackGenerator: async () => ({ fallback: true }),
  });
  assert.equal(result.symptoms[0].attributes.frequency, "few");
  assert.equal(result.questionKey, "symptom:vomiting:blood");
  assert.deepEqual(capturedAnswer, {
    questionKey: "symptom:vomiting:frequency", symptomId: "vomiting", field: "frequency",
    value: "few", evidenceText: patientText,
  });
});

test("Phase 3A production entry recognizes abdominal pain during additional-symptom questioning", async () => {
  let state = phase3aState();
  state = await productionTranscriptTurn(state, "મને તાવ છે");
  assert.equal(state.result.questionKey, "symptom:fever:duration");
  state = await productionTranscriptTurn(state, "બે દિવસથી");
  assert.equal(state.result.questionKey, "symptom:fever:severity");
  state = await productionTranscriptTurn(state, "હળવો");
  assert.equal(state.result.questionKey, "general:additionalSymptoms");
  state = await productionTranscriptTurn(state, "મને પેટમાં દુખાવો છે");
  assert.equal(symptomById(state, "abdominalPain")?.present, true);
  assert.equal(state.result.questionKey, "symptom:abdominalPain:duration");
});

test("production entry canonicalizes abdominal-pain severity સખત without repeating severity", async () => {
  let state = phase3aState();
  state = await productionTranscriptTurn(state, "મને પેટમાં દુખાવો છે");
  assert.equal(symptomById(state, "abdominalPain")?.present, true);
  assert.equal(state.result.questionKey, "symptom:abdominalPain:duration");

  state = await productionTranscriptTurn(state, "બે દિવસથી");
  assert.equal(symptomById(state, "abdominalPain")?.duration, "2 days");
  assert.equal(state.result.questionKey, "symptom:abdominalPain:severity");

  state = await productionTranscriptTurn(state, "સખત");
  assert.equal(symptomById(state, "abdominalPain")?.severity, "severe");
  assert.equal(state.result.answeredInformation[0]?.value, "severe");
  assert.equal(state.conversation.at(-2)?.content, "સખત");
  assert.equal(state.result.questionKey, "symptom:abdominalPain:location");
  assert.notEqual(state.result.questionKey, "symptom:abdominalPain:severity");
});

test("Phase 3A production entry treats પેટ માં and પેટમાં as the same symptom", async () => {
  for (const wording of ["મને પેટ માં દુખાવો છે", "મને પેટમાં દુખાવો છે"]) {
    let state = phase3aState();
    state = await productionTranscriptTurn(state, wording);
    assert.deepEqual(state.symptoms.map(({ id, present }) => ({ id, present })), [
      { id: "abdominalPain", present: true },
    ]);
    assert.equal(state.result.questionKey, "symptom:abdominalPain:duration");
  }
});

test("Phase 3A production entry preserves fever present-to-denied correction", async () => {
  let state = phase3aState();
  state = await productionTranscriptTurn(state, "મને તાવ છે");
  assert.equal(symptomById(state, "fever")?.present, true);
  assert.equal(state.result.questionKey, "symptom:fever:duration");
  state = await productionTranscriptTurn(state, "હવે તાવ નથી");
  assert.equal(symptomById(state, "fever")?.present, false);
  assert.equal(symptomById(state, "fever")?.correctionCount, 1);
  assert.equal(state.result.questionKey, "general:additionalSymptoms");
});

test("Phase 3A production entry preserves multi-symptom clause negation", async () => {
  let state = phase3aState();
  state = await productionTranscriptTurn(state, "મને તાવ છે પણ ઉધરસ નથી");
  assert.equal(symptomById(state, "fever")?.present, true);
  assert.equal(symptomById(state, "cough")?.present, false);
  assert.equal(state.result.questionKey, "symptom:fever:duration");
});

test("Phase 3A production entry keeps a patient why-question from changing clinical state", async () => {
  let state = phase3aState();
  state = await productionTranscriptTurn(state, "મને તાવ છે");
  const before = structuredClone(state.symptoms);
  assert.equal(state.result.questionKey, "symptom:fever:duration");
  state = await productionTranscriptTurn(state, "તમે આ કેમ પૂછો છો?");
  assert.deepEqual(state.symptoms, before);
  assert.equal(state.result.questionKey, "symptom:fever:duration");
});

test("Phase 3A production entry clarifies a vague duration only once", async () => {
  let state = phase3aState();
  state = await productionTranscriptTurn(state, "મને તાવ છે");
  assert.equal(state.result.questionKey, "symptom:fever:duration");

  state = await productionTranscriptTurn(state, "થોડા સમયથી");
  assert.equal(symptomById(state, "fever")?.duration, null);
  assert.equal(state.result.questionKey, "symptom:fever:duration");
  assert.match(state.result.assistantMessageEnglish, /hours, days, weeks, or months/);
  assert.match(state.result.assistantMessageEnglish, /How long/);
  assert.match(state.result.assistantMessage, /કલાક, દિવસ, અઠવાડિયા કે મહિના/);

  state = await productionTranscriptTurn(state, "ખબર નથી");
  assert.equal(symptomById(state, "fever")?.duration, null);
  assert.equal(state.result.questionKey, "symptom:fever:severity");
  assert.doesNotMatch(state.result.assistantMessage, /માફ કરશો/);
  assert.deepEqual(
    state.result.completion.missingRequiredFields.map(({ questionKey }) => questionKey),
    ["symptom:fever:duration", "symptom:fever:severity"],
  );
});

function vomitingHeadacheFrequencyState() {
  return {
    patientTurns: 0,
    conversation: [{
      role: "assistant",
      content: "તમને અંદાજે કેટલી વાર ઉલ્ટી થઈ છે?",
      questionKey: "symptom:vomiting:frequency",
      questionType: "symptom",
    }],
    symptoms: [
      { id: "vomiting", present: true, duration: "1 day", severity: null,
        attributes: { blood: false }, evidence: "ઉલટી થાય છે" },
      { id: "headache", present: true, duration: null, severity: null,
        attributes: {}, evidence: "માથું દુખે છે" },
    ],
  };
}

function assertQuestionAligned(result, questionKey, englishQuestion) {
  assert.equal(result.questionKey, questionKey);
  assert.match(result.assistantMessageEnglish, new RegExp(englishQuestion.replace(/[?]/g, "\\?")));
}

test("exact vomiting-frequency and headache-duration transcript retains the unresolved question", async () => {
  let state = vomitingHeadacheFrequencyState();

  state = await productionTranscriptTurn(state, "બહુ વાર");
  assert.equal(symptomById(state, "vomiting").attributes.frequency, "many");
  assert.equal(symptomById(state, "headache").duration, null);
  assertQuestionAligned(state.result, "symptom:headache:duration", "How long have you had the headache?");

  const evidenceBeforeInvalid = structuredClone(state.symptoms.map(({ evidence }) => evidence));
  state = await productionTranscriptTurn(state, "3");
  assert.equal(symptomById(state, "vomiting").attributes.frequency, "many");
  assert.equal(symptomById(state, "headache").duration, null);
  assert.deepEqual(state.symptoms.map(({ evidence }) => evidence), evidenceBeforeInvalid);
  assertQuestionAligned(state.result, "symptom:headache:duration", "How long have you had the headache?");
  assert.match(state.result.assistantMessageEnglish, /hours, days, weeks, or months/);

  state = await productionTranscriptTurn(state, "3 દિવસથી");
  assert.equal(symptomById(state, "headache").duration, "3 days");
  assert.equal(symptomById(state, "vomiting").attributes.frequency, "many");
  assertQuestionAligned(state.result, "symptom:headache:severity", "Is the headache mild, moderate, or severe?");
});

test("two invalid duration answers exhaust retention without filling the field", async () => {
  let state = vomitingHeadacheFrequencyState();
  state = await productionTranscriptTurn(state, "બહુ વાર");
  state = await productionTranscriptTurn(state, "3");
  assert.equal(state.result.questionKey, "symptom:headache:duration");
  state = await productionTranscriptTurn(state, "4");
  assert.equal(symptomById(state, "headache").duration, null);
  assertQuestionAligned(state.result, "symptom:headache:severity", "Is the headache mild, moderate, or severe?");
});

test("a correction denying the current symptom permits deterministic recomputation", async () => {
  let state = vomitingHeadacheFrequencyState();
  state = await productionTranscriptTurn(state, "બહુ વાર");
  assert.equal(state.result.questionKey, "symptom:headache:duration");
  state = await productionTranscriptTurn(state, "હવે માથાનો દુખાવો નથી");
  assert.equal(symptomById(state, "headache").present, false);
  assert.equal(state.result.questionKey, "general:additionalSymptoms");
});

test("successful provider and development-v3 paths share unresolved-question retention", async () => {
  const base = vomitingHeadacheFrequencyState();
  const afterFrequency = await productionTranscriptTurn(base, "બહુ વાર");
  const patientMessage = { role: "patient", content: "3", id: "shared-invalid" };
  const input = {
    patient: { language: "Gujarati" }, language: "Gujarati", patientMessage: "3",
    conversation: [...afterFrequency.conversation, patientMessage],
    existingSymptoms: afterFrequency.symptoms, vitals: {},
  };
  const providerResult = await generateConversationTurn(input, {
    providerGenerator: async () => ({
      text: JSON.stringify({ detectedLanguage: "Gujarati", patientReplyEnglish: "3",
        symptoms: [], answeredInformation: [], conversationComplete: false, confidence: 0.8 }),
      provider: "mock", model: "mock-provider",
    }),
  });
  assertQuestionAligned(providerResult, "symptom:headache:duration", "How long have you had the headache?");

  const { result: developmentResult } = await developmentTurn(
    developmentInput("3", {
      conversation: afterFrequency.conversation,
      existingSymptoms: afterFrequency.symptoms,
    }),
    v3Interpretation({ needsClarification: true,
      acknowledgementIntent: { type: "clarification_needed", evidenceText: null } })
  );
  assertQuestionAligned(developmentResult, "symptom:headache:duration", "How long have you had the headache?");
});

test("exact Gujarati correction and echo transcript preserves controller state after every turn", async () => {
  let state = { patientTurns: 0, conversation: [], symptoms: [] };

  state = await transcriptTurn(state, "મને તાવ છે");
  assert.equal(state.symptoms[0].id, "fever");
  assert.equal(state.symptoms[0].present, true);
  assert.equal(state.result.questionKey, "symptom:fever:duration");

  state = await transcriptTurn(state, "હવે તાવ નથી");
  assert.equal(state.symptoms[0].present, false);
  assert.equal(state.symptoms[0].duration, null);
  assert.equal(state.result.questionKey, "general:additionalSymptoms");

  const historyBeforeEcho = structuredClone(state.symptoms[0].assertionHistory);
  state = await transcriptTurn(state, "તમને તાવ કેટલા દિવસથી છે?");
  assert.equal(state.symptoms[0].present, false);
  assert.equal(state.symptoms[0].duration, null);
  assert.deepEqual(state.symptoms[0].assertionHistory, historyBeforeEcho);
  assert.deepEqual(state.result.answeredInformation, []);
  assert.equal(state.result.questionKey, "general:additionalSymptoms");
  assert.match(state.result.assistantMessage, /જવાબ સ્પષ્ટ સમજાયો નહીં/);

  state = await transcriptTurn(state, "હવે ફરી તાવ છે");
  assert.equal(state.symptoms[0].present, true);
  assert.equal(state.symptoms[0].duration, null);
  assert.equal(state.symptoms[0].severity, null);
  assert.equal(state.result.questionKey, "symptom:fever:duration");
  assert.equal(state.result.conversationComplete, false);
});

test("echo plus a valid Gujarati duration updates only duration", async () => {
  const initial = await fallbackTurn("મને તાવ છે");
  const result = await createConversationFallback({
    patient: { language: "Gujarati" }, language: "Gujarati", vitals: {},
    patientMessage: "કેટલા દિવસથી? ગઈકાલથી",
    existingSymptoms: initial.symptoms,
    conversation: [
      { role: "assistant", content: "તમને તાવ કેટલા દિવસથી છે?", questionKey: "symptom:fever:duration" },
      { role: "patient", content: "કેટલા દિવસથી? ગઈકાલથી", id: "message-2" },
    ],
  });
  assert.equal(result.symptoms[0].duration, "since yesterday");
  assert.deepEqual(result.answeredInformation, [{ symptomId: "fever", field: "duration", value: "since yesterday" }]);
  assert.equal(result.symptoms[0].present, true);
  assert.equal(result.questionKey, "symptom:fever:severity");
});

test("echo plus denial preserves correction and issues no obsolete duration clarification", async () => {
  const initial = await fallbackTurn("મને તાવ છે");
  const result = await createConversationFallback({
    patient: { language: "Gujarati" }, language: "Gujarati", vitals: {},
    patientMessage: "કેટલા દિવસથી? હવે તાવ નથી",
    existingSymptoms: initial.symptoms,
    conversation: [
      { role: "assistant", content: "તમને તાવ કેટલા દિવસથી છે?", questionKey: "symptom:fever:duration" },
      { role: "patient", content: "કેટલા દિવસથી? હવે તાવ નથી", id: "message-2" },
    ],
  });
  assert.equal(result.symptoms[0].present, false);
  assert.equal(result.symptoms[0].duration, null);
  assert.equal(result.questionKey, "general:additionalSymptoms");
  assert.doesNotMatch(result.assistantMessage, /જવાબ સમજાયો નથી/);
});

test("development v2 integration preserves the exact original fever transcript state", async () => {
  let symptoms = [];
  let conversation = [];
  const turns = [
    {
      patient: "મને તાવ છે",
      interpretation: v2Interpretation({
        englishMeaning: "I have a fever.",
        symptomAssertions: [{ symptomId: "fever", status: "present", duration: null, severity: null, attributes: { chills: null }, evidenceText: "મને તાવ છે" }],
      }),
      expectedPresent: true,
      assistant: { content: "તમને તાવ કેટલા દિવસથી છે?", questionKey: "symptom:fever:duration" },
    },
    {
      patient: "હવે તાવ નથી",
      interpretation: v2Interpretation({
        englishMeaning: "I no longer have a fever.", interactionType: "correction",
        interactionSignals: { answer: false, newInformation: false, correction: true, denial: false, patientQuestion: false, confusion: false, questionEcho: false, refusal: false, unknown: false },
        questionReference: { questionKey: "symptom:fever:duration", isEcho: false, answersQuestion: false },
        symptomAssertions: [{ symptomId: "fever", status: "denied", duration: null, severity: null, attributes: { chills: null }, evidenceText: "હવે તાવ નથી" }],
        corrections: [{ symptomId: "fever", from: "present", to: "denied", evidenceText: "હવે તાવ નથી" }],
      }),
      expectedPresent: false,
      assistant: { content: "શું આના સિવાય તમને બીજી કોઈ તકલીફ કે બીમારી છે?", questionKey: "general:additionalSymptoms" },
    },
    {
      patient: "તમને તાવ કેટલા દિવસથી છે?",
      expectedCalls: 0,
      interpretation: v2Interpretation({
        englishMeaning: "How many days have you had fever?", interactionType: "question_echo",
        interactionSignals: { answer: false, newInformation: false, correction: false, denial: false, patientQuestion: false, confusion: false, questionEcho: true, refusal: false, unknown: false },
        questionReference: { questionKey: "symptom:fever:duration", isEcho: true, answersQuestion: false },
      }),
      expectedPresent: false,
      assistant: { content: "તમને કેટલો તાવ રહે છે: થોડો, મધ્યમ કે વધારે?", questionKey: "symptom:fever:severity" },
    },
    {
      patient: "હવે ફરી તાવ છે",
      interpretation: v2Interpretation({
        englishMeaning: "The fever has returned.", interactionType: "correction",
        interactionSignals: { answer: false, newInformation: false, correction: true, denial: false, patientQuestion: false, confusion: false, questionEcho: false, refusal: false, unknown: false },
        questionReference: { questionKey: "symptom:fever:severity", isEcho: false, answersQuestion: false },
        symptomAssertions: [{ symptomId: "fever", status: "present", duration: null, severity: null, attributes: { chills: null }, evidenceText: "હવે ફરી તાવ છે" }],
        corrections: [{ symptomId: "fever", from: "denied", to: "present", evidenceText: "હવે ફરી તાવ છે" }],
      }),
      expectedPresent: true,
    },
  ];

  for (const turn of turns) {
    const input = developmentInput(turn.patient, { conversation, existingSymptoms: symptoms });
    const { result, calls } = await developmentTurn(input, turn.interpretation,
      turn.expectedCalls === 0 ? { fallbackGenerator: createConversationFallback } : {});
    assert.equal(calls, turn.expectedCalls ?? 1);
    assert.notEqual(result.fallback, true);
    symptoms = result.symptoms;
    assert.equal(symptoms.find(({ id }) => id === "fever").present, turn.expectedPresent);
    if (turn.patient.includes("કેટલા દિવસથી")) {
      assert.equal(result.answeredInformation.length, 0);
      assert.equal(symptoms.find(({ id }) => id === "fever").duration, null);
    }
    conversation = input.conversation;
    if (turn.assistant) conversation.push({ role: "assistant", ...turn.assistant });
  }
  assert.equal(symptoms[0].assertionHistory.length, 3);
  assert.equal(symptoms[0].correctionCount, 2);
});

test("development v2 keeps patient questions separate while deterministic engine asks next question", async () => {
  const message = "મને ઉધરસ છે; શું દવા લેવી?";
  const interpretation = v2Interpretation({
    interactionType: "patient_question",
    interactionSignals: { answer: false, newInformation: true, correction: false, denial: false, patientQuestion: true, confusion: false, questionEcho: false, refusal: false, unknown: false },
    symptomAssertions: [{ symptomId: "cough", status: "present", duration: null, severity: null, attributes: { chills: null }, evidenceText: "મને ઉધરસ છે" }],
  });
  const { result } = await developmentTurn(developmentInput(message), interpretation);
  assert.equal(result.questionKey, "symptom:cough:duration");
  assert.match(result.assistantMessage, /^તમારો પ્રશ્ન સમજાયો છે\./);
  assert.doesNotMatch(result.assistantMessage, /દવા લેવી/);
});

test("development v2 preserves unsupported urinary findings without triage influence", async () => {
  const message = "પેશાબ કરતી વખતે બળતરા થાય છે";
  const finding = {
    category: "symptom", originalText: message,
    englishMeaning: "There is burning during urination.",
    reason: "no_supported_catalog_match", confidence: 0.9,
  };
  const { result } = await developmentTurn(developmentInput(message), v2Interpretation({
    unmappedFindings: [finding],
  }));
  assert.deepEqual(result.symptoms, []);
  assert.equal(result.redFlags.hasRedFlag, false);
  assert.equal(result.unmappedFindings[0].originalText, message);
  assert.equal(result.unmappedFindings[0].triageEligible, false);
});

test("development v2 preserves clause-level positive and negative evidence", async () => {
  const message = "મને ચક્કર આવે છે પણ ઉલટી થતી નથી";
  const { result } = await developmentTurn(developmentInput(message), v2Interpretation({
    symptomAssertions: [
      { symptomId: "dizziness", status: "present", duration: null, severity: null, attributes: { chills: null }, evidenceText: "ચક્કર આવે છે" },
      { symptomId: "vomiting", status: "denied", duration: null, severity: null, attributes: { chills: null }, evidenceText: "ઉલટી થતી નથી" },
    ],
  }));
  assert.deepEqual(Object.fromEntries(result.symptoms.map(({ id, present }) => [id, present])), {
    dizziness: true, vomiting: false,
  });
  assert.equal(result.symptoms[1].evidence.originalText, "ઉલટી થતી નથી");
  assert.equal(result.symptoms[1].evidence.extractionMethod, "model");
});

test("development v2 atomically falls back on provider failure, uncertainty, and answer conflicts", async () => {
  const fallbackResult = { source: "existing-production-pipeline" };
  const fallbackGenerator = async () => fallbackResult;
  const failed = await generateDevelopmentInterpreterTurn(developmentInput("અલગ સંદેશ"), {
    interpreterCall: async () => { throw new Error("provider failed"); },
    fallbackGenerator,
  });
  assert.equal(failed, fallbackResult);

  const uncertain = await developmentTurn(developmentInput("કદાચ ઉધરસ હશે"), v2Interpretation({
    symptomAssertions: [{ symptomId: "cough", status: "uncertain", duration: null, severity: null, attributes: { chills: null }, evidenceText: "કદાચ ઉધરસ હશે" }],
  }), { fallbackGenerator });
  assert.equal(uncertain.result, fallbackResult);

  const question = { role: "assistant", content: "તાવ કેટલો વધારે છે?", questionKey: "symptom:fever:severity" };
  const conflictInput = developmentInput("વધારે છે", {
    conversation: [question],
    existingSymptoms: [{ id: "fever", present: true, duration: null, severity: null, attributes: {} }],
  });
  const conflict = v2Interpretation({
    interactionType: "answer",
    interactionSignals: { answer: true, newInformation: false, correction: false, denial: false, patientQuestion: false, confusion: false, questionEcho: false, refusal: false, unknown: false },
    questionReference: { questionKey: question.questionKey, isEcho: false, answersQuestion: true },
    questionAnswer: { questionKey: question.questionKey, answerType: "severity", value: "severe", evidenceText: "વધારે" },
    symptomAssertions: [{ symptomId: "fever", status: "present", duration: null, severity: "mild", attributes: { chills: null }, evidenceText: "વધારે છે" }],
  });
  const conflicted = await developmentTurn(conflictInput, conflict, { fallbackGenerator });
  assert.equal(conflicted.result, fallbackResult);
});

test("development v2 red flags and completion override every interpreter reply", async () => {
  const red = await developmentTurn(
    developmentInput("મને માથું દુખે છે", { vitals: { oxygen: 88 } }),
    v2Interpretation({ symptomAssertions: [{ symptomId: "headache", status: "present", duration: null, severity: null, attributes: { chills: null }, evidenceText: "માથું દુખે છે" }] })
  );
  assert.equal(red.result.redFlags.interruptConversation, true);
  assert.equal(red.result.questionKey, null);
  assert.doesNotMatch(red.result.assistantMessage, /મોડેલ જવાબ|માહિતી નોંધાઈ/);

  const additionalQuestion = { role: "assistant", content: "બીજી તકલીફ છે?", questionKey: "general:additionalSymptoms" };
  const completionInput = developmentInput("ના", {
    conversation: [additionalQuestion],
    existingSymptoms: [{ id: "fever", present: true, duration: "2 days", severity: "mild", attributes: {} }],
  });
  const completion = v2Interpretation({
    interactionType: "answer",
    interactionSignals: { answer: true, newInformation: false, correction: false, denial: false, patientQuestion: false, confusion: false, questionEcho: false, refusal: false, unknown: false },
    questionReference: { questionKey: additionalQuestion.questionKey, isEcho: false, answersQuestion: true },
    questionAnswer: { questionKey: additionalQuestion.questionKey, answerType: "additional_symptoms", value: false, evidenceText: "ના" },
  });
  const completed = await developmentTurn(completionInput, completion);
  assert.equal(completed.result.conversationComplete, true);
  assert.equal(completed.result.questionKey, null);
  assert.doesNotMatch(completed.result.assistantMessage, /મોડેલ જવાબ|સમજાયું/);
});

test("development v2 displayed deterministic question and stored key stay aligned", async () => {
  const message = "મને તાવ છે";
  const { result } = await developmentTurn(developmentInput(message), v2Interpretation({
    symptomAssertions: [{ symptomId: "fever", status: "present", duration: null, severity: null, attributes: { chills: null }, evidenceText: message }],
  }));
  assert.equal(result.questionKey, "symptom:fever:duration");
  assert.match(result.assistantMessage, /તમને કેટલા સમયથી તાવ છે\?$/);
  assert.match(result.assistantMessageEnglish, /How long have you had the fever\?$/);
  assert.doesNotMatch(result.assistantMessage, /મોડેલ જવાબ વપરાશમાં ન લેવો/);
});

test("Phase 3B exact historical echo bypasses incorrect model classification", async () => {
  const old = { role: "assistant", content: "તમને તાવ કેટલા દિવસથી છે?", questionKey: "symptom:fever:duration" };
  const current = { role: "assistant", content: "બીજી તકલીફ છે?", questionKey: "general:additionalSymptoms" };
  let interpreterCalls = 0;
  let legacyProviderCalls = 0;
  const symptoms = [{ id: "fever", present: false, duration: null, severity: null, attributes: {} }];
  const result = await generateDevelopmentInterpreterTurn(developmentInput(old.content, {
    conversation: [old, current], existingSymptoms: symptoms,
  }), {
    interpreterCall: async () => { interpreterCalls += 1; return { interpretation: v3Interpretation({
      patientQuestion: { category: "other", evidenceText: old.content },
    }) }; },
    fallbackGenerator: async () => {
      legacyProviderCalls += 1;
      throw new Error("legacy/provider path must not run for an exact echo");
    },
  });
  assert.equal(interpreterCalls, 0);
  assert.equal(legacyProviderCalls, 0);
  assert.deepEqual(result.symptoms.map(({ id, present, duration, severity, attributes }) =>
    ({ id, present, duration, severity, attributes })), symptoms);
  assert.equal(result.questionKey, current.questionKey);
  assert.equal(result.answeredInformation.length, 0);
  assert.equal(result.metadata.provider, "deterministic");
});

test("Phase 3B contextual answers and candidate alignment remain deterministic", async () => {
  for (const frequencyText of ["2", "બે વખત"]) {
    const question = { role: "assistant", content: "કેટલી વાર ઉલ્ટી થઈ?", questionKey: "symptom:vomiting:frequency" };
    const input = developmentInput(frequencyText, { conversation: [question], existingSymptoms: [
      { id: "vomiting", present: true, duration: "1 day", severity: null, attributes: {} },
    ] });
    const { result } = await developmentTurn(input, v3Interpretation({
      suggestedQuestionKey: "symptom:fever:duration",
      acknowledgementIntent: { type: "answer_received", evidenceText: frequencyText },
    }));
    assert.equal(result.symptoms[0].attributes.frequency, 2);
    assert.equal(result.questionKey, "symptom:vomiting:blood");
    assert.match(result.assistantMessageEnglish, /blood/i);
  }
});

test("development v3 retains a grounded inline fever duration and advances to severity", async () => {
  const message = "મને બે દિવસથી તાવ છે";
  const { result } = await developmentTurn(developmentInput(message), v3Interpretation({
    englishMeaning: "I have had a fever for two days.",
    symptomAssertions: [{ symptomId: "fever", status: "present", duration: null,
      severity: null, attributes: {}, evidenceText: "તાવ છે" }],
  }));
  const fever = result.symptoms.find(({ id }) => id === "fever");
  assert.equal(fever.present, true);
  assert.equal(fever.duration, "2 days");
  assert.equal(fever.evidence.originalText, message);
  assert.equal(result.questionKey, "symptom:fever:severity");
});

test("development v3 attaches inline durations to their independent symptom clauses", async () => {
  const message = "મને બે દિવસથી તાવ છે અને કાલથી પેટમાં દુખે છે";
  const { result } = await developmentTurn(developmentInput(message), v3Interpretation({
    symptomAssertions: [
      { symptomId: "fever", status: "present", duration: null, severity: null, attributes: {}, evidenceText: "તાવ છે" },
      { symptomId: "abdominalPain", status: "present", duration: null, severity: null, attributes: {}, evidenceText: "પેટમાં દુખે છે" },
    ],
  }));
  const fever = result.symptoms.find(({ id }) => id === "fever");
  const abdominalPain = result.symptoms.find(({ id }) => id === "abdominalPain");
  assert.equal(fever.duration, "2 days");
  assert.equal(fever.evidence.originalText, "મને બે દિવસથી તાવ છે");
  assert.equal(abdominalPain.duration, "since yesterday");
  assert.equal(abdominalPain.evidence.originalText, "કાલથી પેટમાં દુખે છે");
  assert.equal(result.questionKey, "symptom:fever:severity");
});

test("development v3 retains fever duration alongside an independently denied cough", async () => {
  const message = "મને બે દિવસથી તાવ છે પણ ઉધરસ નથી";
  const { result } = await developmentTurn(developmentInput(message), v3Interpretation({
    symptomAssertions: [
      { symptomId: "fever", status: "present", duration: null, severity: null, attributes: {}, evidenceText: "તાવ છે" },
      { symptomId: "cough", status: "denied", duration: null, severity: null, attributes: {}, evidenceText: "ઉધરસ નથી" },
    ],
  }));
  assert.equal(result.symptoms.find(({ id }) => id === "fever").duration, "2 days");
  assert.equal(result.symptoms.find(({ id }) => id === "cough").present, false);
  assert.equal(result.questionKey, "symptom:fever:severity");
});

test("development v3 does not retain a duration rejected for missing patient grounding", async () => {
  const message = "મને તાવ છે";
  const raw = v3Interpretation({
    symptomAssertions: [{ symptomId: "fever", status: "present", duration: "2 days",
      severity: null, attributes: {}, evidenceText: message }],
  });
  const validated = validateInterpreterOutput(raw, {
    latestPatientMessage: message,
    allowedSymptomIds: ["fever"],
    currentSymptoms: [],
  });
  assert.equal(validated.interpretation.symptomAssertions[0].duration, null);
  const { result } = await developmentTurn(developmentInput(message), validated.interpretation);
  assert.equal(result.symptoms.find(({ id }) => id === "fever").duration, null);
  assert.equal(result.questionKey, "symptom:fever:duration");
});

test("Phase 3B preserves independent symptoms, corrections, negation and safe acknowledgements", async () => {
  const message = "હવે તાવ નથી પણ ઉધરસ છે";
  const existing = [{ id: "fever", present: true, duration: null, severity: null, attributes: {} }];
  const { result } = await developmentTurn(developmentInput(message, { existingSymptoms: existing }), v3Interpretation({
    suggestedDialogueAction: "complete_for_nurse_review",
    symptomAssertions: [
      { symptomId: "fever", status: "denied", duration: null, severity: null, attributes: {}, evidenceText: "તાવ નથી" },
      { symptomId: "cough", status: "present", duration: null, severity: null, attributes: {}, evidenceText: "ઉધરસ છે" },
    ],
    corrections: [{ symptomId: "fever", from: "present", to: "denied", evidenceText: "તાવ નથી" }],
    acknowledgementIntent: { type: "correction_noted", evidenceText: "તાવ નથી" },
  }));
  assert.deepEqual(Object.fromEntries(result.symptoms.map(({ id, present }) => [id, present])), { fever: false, cough: true });
  assert.equal(result.questionKey, "symptom:cough:duration");
  assert.match(result.assistantMessage, /સુધારો નોંધાયો/);
});

test("Phase 3B patient process question uses fixed explanation while keeping new abdominal pain", async () => {
  const message = "આ કેમ પૂછો છો? મને પેટમાં દુખાવો છે";
  const { result } = await developmentTurn(developmentInput(message, {
    conversation: [{ role: "assistant", content: "બીજી તકલીફ છે?", questionKey: "general:additionalSymptoms" }],
  }), v3Interpretation({
    suggestedDialogueAction: "complete_for_nurse_review",
    patientQuestion: { category: "process", evidenceText: "આ કેમ પૂછો છો?" },
    symptomAssertions: [{ symptomId: "abdominalPain", status: "present", duration: null, severity: null, attributes: {}, evidenceText: "પેટમાં દુખાવો છે" }],
    acknowledgementIntent: { type: "patient_question_noted", evidenceText: "આ કેમ પૂછો છો?" },
  }));
  assert.equal(result.symptoms[0].id, "abdominalPain");
  assert.equal(result.questionKey, "symptom:abdominalPain:duration");
  assert.match(result.assistantMessage, /નર્સને/);
});

test("Phase 3B unsafe optional output does not replace safe controller behavior", async () => {
  const message = "મને તાવ છે અને ઉધરસ છે";
  const { result } = await developmentTurn(developmentInput(message), v3Interpretation({
    suggestedQuestionKey: "invented:key",
    symptomAssertions: [
      { symptomId: "fever", status: "present", duration: null, severity: null, attributes: {}, evidenceText: "તાવ છે" },
      { symptomId: "cough", status: "present", duration: null, severity: null, attributes: {}, evidenceText: "ઉધરસ છે" },
    ],
    acknowledgementIntent: null,
  }));
  assert.equal(result.questionKey, "symptom:fever:duration");
  assert.match(result.assistantMessageEnglish, /How long have you had the fever\?$/);
  assert.doesNotMatch(result.assistantMessage, /diagnosis|medicine/i);
});

test("Phase 3B provider failure falls back and deterministic safety overrides v3", async () => {
  const fallback = { source: "production-fallback" };
  assert.equal(await generateDevelopmentInterpreterTurn(developmentInput("અસ્પષ્ટ"), {
    interpreterCall: async () => { throw new Error("provider failed"); }, fallbackGenerator: async () => fallback,
  }), fallback);

  const red = await developmentTurn(developmentInput("મને માથું દુખે છે", { vitals: { oxygen: 88 } }),
    v3Interpretation({ symptomAssertions: [{ symptomId: "headache", status: "present", duration: null,
      severity: null, attributes: {}, evidenceText: "માથું દુખે છે" }] }));
  assert.equal(red.result.questionKey, null);
  assert.equal(red.result.redFlags.interruptConversation, true);
});

test("negative additional-symptoms answer completes without repeating the terminal follow-up", async () => {
  const input = {
    patient: { language: "English" }, vitals: {},
    existingSymptoms: [{ id: "fever", name: "fever", present: true, duration: "3 days", severity: "mild" }],
    conversation: [{ role: "assistant", content: "Are you experiencing any other symptoms?",
      questionKey: "general:additionalSymptoms", questionType: "general" }],
    patientMessage: "no",
  };
  const fallback = await createConversationFallback(input);
  assert.equal(fallback.conversationComplete, true);
  assert.equal(fallback.completion.additionalSymptomsResolved, true);
  assert.equal(fallback.questionKey, null);
  assert.doesNotMatch(fallback.assistantMessageEnglish, /other symptoms/i);
  let providerCalls = 0;
  const production = await generateConversationTurn(input, {
    providerGenerator: async () => { providerCalls += 1; throw new Error("must not run"); },
  });
  assert.equal(providerCalls, 0);
  assert.equal(production.conversationComplete, true);
  assert.equal(production.questionKey, null);
});

test("development v3 preserves explicit false for terminal general answer", async () => {
  const input = developmentInput("no", {
    existingSymptoms: [{ id: "fever", name: "fever", present: true, duration: "3 days", severity: "mild" }],
    conversation: [{ role: "assistant", content: "Are there any other symptoms?",
      questionKey: "general:additionalSymptoms", questionType: "general" }], language: "English",
  });
  const result = await generateDevelopmentInterpreterTurn(input, {
    interpreterCall: async () => ({ interpretation: v3Interpretation({
      suggestedDialogueAction: "acknowledge_and_continue",
      questionAnswer: { questionKey: "general:additionalSymptoms", answerType: "additional_symptoms",
        value: false, evidenceText: "no" },
    }), provider: "groq", model: "test" }),
  });
  assert.equal(result.answeredInformation[0].value, false);
  assert.equal(result.conversationComplete, true);
  assert.equal(result.completion.additionalSymptomsResolved, true);
  assert.equal(result.questionKey, null);
});

test("offline controller is retry-free and bypasses every cloud-capable fallback", async () => {
  const input = developmentInput("મને તાવ છે");
  const before = structuredClone(input);
  const failures = ["timeout", "connection", "malformed JSON", "uncertainty", "unknown ID", "conflict"];
  for (const failure of failures) {
    let ollamaCalls = 0;
    let cloudFallbackCalls = 0;
    const result = await generateDevelopmentInterpreterTurn(input, {
      provider: "ollama",
      interpreterCall: async ({ provider }) => {
        ollamaCalls += 1;
        assert.equal(provider, "ollama");
        throw new Error(failure);
      },
      fallbackGenerator: async () => {
        cloudFallbackCalls += 1;
        throw new Error("offline mode reached a cloud-capable fallback");
      },
    });
    assert.equal(ollamaCalls, 1);
    assert.equal(cloudFallbackCalls, 0);
    assert.equal(result.metadata.source, "deterministic-fallback");
    assert.equal(result.questionKey, "symptom:fever:duration");
    assert.equal(result.symptoms.find(({ id }) => id === "fever")?.present, true);
    assert.deepEqual(input, before);
  }
});

test("online and offline valid v3 interpretations produce equivalent deterministic state", async () => {
  const input = developmentInput("મને તાવ છે");
  const interpretation = v3Interpretation({
    symptomAssertions: [{ symptomId: "fever", status: "present", duration: null,
      severity: null, attributes: {}, evidenceText: "મને તાવ છે" }],
  });
  const run = (provider) => generateDevelopmentInterpreterTurn(input, {
    provider,
    interpreterCall: async ({ provider: received }) => ({
      interpretation, provider: received, model: `${received}-test`,
    }),
  });
  const [online, offline] = await Promise.all([run("groq"), run("ollama")]);
  assert.deepEqual(offline.symptoms, online.symptoms);
  assert.equal(offline.questionKey, online.questionKey);
  assert.equal(offline.assistantMessage, online.assistantMessage);
  assert.match(offline.assistantMessage, /તાવ/);
});

