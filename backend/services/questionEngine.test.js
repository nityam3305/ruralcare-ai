import assert from "node:assert/strict";
import test from "node:test";

import { getNextQuestion } from "./questionEngine.js";

function symptom(id, overrides = {}) {
  return {
    id,
    name: id === "fever" ? "Fever" : "Cough",
    present: true,
    duration: null,
    severity: null,
    confidence: 0.95,
    attributes: {},
    source: "patient",
    ...overrides,
  };
}

function assistant(questionKey, content = "Gujarati follow-up") {
  return {
    role: "assistant",
    content,
    questionKey,
    questionType: questionKey.startsWith("symptom:") ? "symptom" : "general",
  };
}

function patient(content = "ગુજરાતી જવાબ") {
  return { role: "patient", content };
}

test("Gujarati fever with a stable catalog ID selects symptom:fever:duration", () => {
  const nextQuestion = getNextQuestion({
    patient: { language: "Gujarati" },
    symptoms: [symptom("fever")],
    conversation: [patient("મને તાવ છે")],
  });

  assert.equal(nextQuestion?.questionKey, "symptom:fever:duration");
  assert.equal(nextQuestion?.symptomId, "fever");
});

test("answered fever duration advances to symptom:fever:severity", () => {
  const nextQuestion = getNextQuestion({
    patient: { language: "Gujarati" },
    symptoms: [symptom("fever", { duration: "3 days" })],
    conversation: [
      patient("મને તાવ છે"),
      assistant("symptom:fever:duration"),
      patient("ત્રણ દિવસથી"),
    ],
  });

  assert.equal(nextQuestion?.questionKey, "symptom:fever:severity");
});

test("answered fever duration and severity advance to general:additionalSymptoms", () => {
  const nextQuestion = getNextQuestion({
    patient: { language: "Gujarati" },
    symptoms: [symptom("fever", { duration: "3 days", severity: "moderate" })],
    conversation: [
      patient("મને તાવ છે"),
      assistant("symptom:fever:duration"),
      patient("ત્રણ દિવસથી"),
      assistant("symptom:fever:severity"),
      patient("મધ્યમ છે"),
    ],
  });

  assert.equal(nextQuestion?.questionKey, "general:additionalSymptoms");
});

test("missing required fields reopen when keys are older than six visible messages", () => {
  const conversation = [
    patient("મને તાવ છે"),
    assistant("symptom:fever:duration"),
    patient("જવાબ 1"),
    assistant("symptom:fever:severity"),
    patient("જવાબ 2"),
    patient("જવાબ 3"),
    patient("જવાબ 4"),
    patient("જવાબ 5"),
    patient("જવાબ 6"),
    patient("જવાબ 7"),
  ];

  assert.ok(conversation.length > 6);
  assert.ok(!conversation.slice(-6).some(
    (message) => message.questionKey === "symptom:fever:duration",
  ));
  assert.equal(
    getNextQuestion({
      patient: { language: "Gujarati" },
      // Leave both fields unanswered: only the full question-key history can
      // prevent these follow-ups from being selected again.
      symptoms: [symptom("fever")],
      conversation,
    })?.questionKey,
    "symptom:fever:duration",
  );
});

test("a denied-to-present correction reopens still-missing fever follow-ups", () => {
  const nextQuestion = getNextQuestion({
    symptoms: [symptom("fever", { present: true })],
    conversation: [
      assistant("symptom:fever:duration"),
      patient("હવે તાવ નથી"),
      assistant("general:additionalSymptoms"),
      patient("હવે ફરી તાવ છે"),
    ],
  });
  assert.equal(nextQuestion?.questionKey, "symptom:fever:duration");
});

test("an unresolved general question can be repeated", () => {
  const nextQuestion = getNextQuestion({
    symptoms: [symptom("fever", { duration: "2 days", severity: "mild" })],
    conversation: [assistant("general:additionalSymptoms"), patient("અસ્પષ્ટ જવાબ")],
  });
  assert.equal(nextQuestion?.questionKey, "general:additionalSymptoms");
});

test("present/denied corrections change which symptoms receive follow-ups", () => {
  const presentToDenied = getNextQuestion({
    patient: { language: "Gujarati" },
    symptoms: [
      symptom("fever", { present: false }),
      symptom("cough", { present: true }),
    ],
    conversation: [patient("ના, તાવ નથી; ઉધરસ છે")],
  });
  assert.equal(presentToDenied?.questionKey, "symptom:cough:duration");

  const deniedToPresent = getNextQuestion({
    patient: { language: "Gujarati" },
    symptoms: [
      symptom("fever", { present: true }),
      symptom("cough", { present: false }),
    ],
    conversation: [patient("હવે તાવ છે; ઉધરસ નથી")],
  });
  assert.equal(deniedToPresent?.questionKey, "symptom:fever:duration");
});
