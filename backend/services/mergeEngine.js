import {
  getAllowedSymptomIds,
  getCatalogEntry,
  isAllowedSymptom,
} from "../config/symptomCatalog.js";

import {
  getLastAssistantQuestion,
  normalizeAssessment,
} from "./stateEngine.js";

function isObject(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

function cleanString(value) {
  return typeof value === "string"
    ? value.trim()
    : "";
}

function normalizeBoolean(value) {
  if (value === true || value === false) {
    return value;
  }

  const text = cleanString(value).toLowerCase();

  if (
    [
      "yes",
      "true",
      "present",
      "positive",
      "1",
    ].includes(text)
  ) {
    return true;
  }

  if (
    [
      "no",
      "false",
      "absent",
      "negative",
      "0",
    ].includes(text)
  ) {
    return false;
  }

  return null;
}

function normalizeSeverity(value) {
  const text = cleanString(value).toLowerCase();

  if (!text) {
    return null;
  }

  if (
    [
      "mild",
      "low",
      "slight",
      "small",
    ].some((item) => text.includes(item))
  ) {
    return "mild";
  }

  if (
    [
      "moderate",
      "medium",
      "manageable",
    ].some((item) => text.includes(item))
  ) {
    return "moderate";
  }

  if (
    [
      "severe",
      "high",
      "very high",
      "extreme",
      "bad",
      "very bad",
      "intense",
      "unbearable",
    ].some((item) => text.includes(item))
  ) {
    return "severe";
  }

  return null;
}

function normalizeDuration(value) {
  const text = cleanString(value);

  if (!text) {
    return null;
  }

  return text;
}

function normalizeConfidence(value) {
  const number = Number(value);

  if (!Number.isFinite(number)) {
    return null;
  }

  if (number > 1) {
    return Math.min(number / 100, 1);
  }

  return Math.max(0, Math.min(number, 1));
}

function normalizeAttributes(attributes) {
  if (!isObject(attributes)) {
    return {};
  }

  const normalized = {};

  for (const [key, value] of Object.entries(attributes)) {
    if (
      value !== undefined &&
      value !== null &&
      value !== ""
    ) {
      normalized[key] = value;
    }
  }

  return normalized;
}

function normalizeExtractedSymptom(symptom) {
  if (!isObject(symptom)) {
    return null;
  }

  const id = cleanString(
    symptom.id ??
      symptom.symptomId ??
      symptom.key
  );

  if (!isAllowedSymptom(id)) {
    return null;
  }

  const catalogEntry = getCatalogEntry(id);

  const present =
    normalizeBoolean(symptom.present);

  return {
    id,

    name:
      cleanString(symptom.name) ||
      catalogEntry?.displayName ||
      id,

    present:
      present === null
        ? true
        : present,

    duration:
      normalizeDuration(symptom.duration),

    severity:
      normalizeSeverity(symptom.severity),

    confidence:
      normalizeConfidence(symptom.confidence),

    attributes:
      normalizeAttributes(symptom.attributes),

    source:
      cleanString(symptom.source) ||
      "model",
  };
}

function mergeAttributeObjects(
  existingAttributes = {},
  incomingAttributes = {}
) {
  return {
    ...normalizeAttributes(existingAttributes),
    ...normalizeAttributes(incomingAttributes),
  };
}

function mergeSingleSymptom(
  existingSymptom,
  incomingSymptom
) {
  if (!existingSymptom) {
    return {
      ...incomingSymptom,
      attributes:
        normalizeAttributes(
          incomingSymptom.attributes
        ),
    };
  }

  return {
    ...existingSymptom,

    name:
      incomingSymptom.name ||
      existingSymptom.name,

    present:
      incomingSymptom.present,

    duration:
      incomingSymptom.duration ??
      existingSymptom.duration ??
      null,

    severity:
      incomingSymptom.severity ??
      existingSymptom.severity ??
      null,

    confidence:
      incomingSymptom.confidence ??
      existingSymptom.confidence ??
      null,

    attributes:
      mergeAttributeObjects(
        existingSymptom.attributes,
        incomingSymptom.attributes
      ),

    source:
      incomingSymptom.source ||
      existingSymptom.source ||
      "patient",
  };
}

function parseYesNo(text) {
  const normalized = cleanString(text)
    .toLowerCase()
    .replace(/[.,!?]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) {
    return null;
  }

  const negativePatterns = [
    /^no$/,
    /^nope$/,
    /^not really$/,
    /^i do not$/,
    /^i don't$/,
    /^never$/,
    /^none$/,
    /^negative$/,
    /^it does not$/,
    /^it doesn't$/,
  ];

  if (
    negativePatterns.some((pattern) =>
      pattern.test(normalized)
    )
  ) {
    return false;
  }

  const positivePatterns = [
    /^yes$/,
    /^yeah$/,
    /^yep$/,
    /^correct$/,
    /^true$/,
    /^it does$/,
    /^i do$/,
    /^sometimes$/,
  ];

  if (
    positivePatterns.some((pattern) =>
      pattern.test(normalized)
    )
  ) {
    return true;
  }

  return null;
}

function parseFrequency(text) {
  const normalized = cleanString(text).toLowerCase();

  if (!normalized) {
    return null;
  }

  const numberMatch = normalized.match(
    /\b(\d+)\b/
  );

  if (numberMatch) {
    return Number(numberMatch[1]);
  }

  const wordNumbers = {
    once: 1,
    twice: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
  };

  for (const [word, number] of Object.entries(
    wordNumbers
  )) {
    if (normalized.includes(word)) {
      return number;
    }
  }

  return normalized;
}

function parsePreviousQuestionAnswer({
  assessment,
  patientMessage,
}) {
  const lastQuestion =
    getLastAssistantQuestion(assessment);

  if (!lastQuestion?.questionKey) {
    return null;
  }

  const [
    questionType,
    symptomId,
    field,
  ] = lastQuestion.questionKey.split(":");

  if (
    questionType !== "symptom" ||
    !isAllowedSymptom(symptomId) ||
    !field
  ) {
    return null;
  }

  const answer = cleanString(patientMessage);

  if (!answer) {
    return null;
  }

  let parsedValue = answer;

  if (field === "severity") {
    parsedValue =
      normalizeSeverity(answer) || answer;
  }

  if (field === "duration") {
    parsedValue = normalizeDuration(answer);
  }

  if (
    [
      "blood",
      "atRest",
      "suddenOnset",
      "fainting",
      "walkingDifficulty",
      "radiation",
    ].includes(field)
  ) {
    const booleanValue = parseYesNo(answer);

    parsedValue =
      booleanValue === null
        ? answer
        : booleanValue;
  }

  if (field === "frequency") {
    parsedValue = parseFrequency(answer);
  }

  if (
    parsedValue === null ||
    parsedValue === ""
  ) {
    return null;
  }

  return {
    symptomId,
    field,
    value: parsedValue,
  };
}

function applyPreviousQuestionAnswer({
  symptoms,
  previousQuestionAnswer,
}) {
  if (!previousQuestionAnswer) {
    return symptoms;
  }

  const {
    symptomId,
    field,
    value,
  } = previousQuestionAnswer;

  let found = false;

  const updatedSymptoms = symptoms.map(
    (symptom) => {
      if (symptom.id !== symptomId) {
        return symptom;
      }

      found = true;

      if (
        field === "duration" ||
        field === "severity"
      ) {
        return {
          ...symptom,
          [field]: value,
        };
      }

      return {
        ...symptom,
        attributes: {
          ...normalizeAttributes(
            symptom.attributes
          ),
          [field]: value,
        },
      };
    }
  );

  if (found) {
    return updatedSymptoms;
  }

  const catalogEntry =
    getCatalogEntry(symptomId);

  const newSymptom = {
    id: symptomId,
    name:
      catalogEntry?.displayName ||
      symptomId,
    present: true,
    duration: null,
    severity: null,
    confidence: null,
    attributes: {},
    source: "conversation",
  };

  if (
    field === "duration" ||
    field === "severity"
  ) {
    newSymptom[field] = value;
  } else {
    newSymptom.attributes[field] = value;
  }

  return [
    ...updatedSymptoms,
    newSymptom,
  ];
}

function rejectHallucinatedSymptoms({
  extractedSymptoms,
  patientMessage,
  existingSymptoms,
}) {
  const message =
    cleanString(patientMessage).toLowerCase();

  const existingIds = new Set(
    existingSymptoms.map(
      (symptom) => symptom.id
    )
  );

  return extractedSymptoms.filter(
    (symptom) => {
      if (
        existingIds.has(symptom.id)
      ) {
        return true;
      }

      if (symptom.present === false) {
        return true;
      }

      const catalogEntry =
        getCatalogEntry(symptom.id);

      const aliases =
        catalogEntry?.aliases || [];

      return aliases.some((alias) =>
        message.includes(
          alias.toLowerCase()
        )
      );
    }
  );
}

export function sanitizeExtractedSymptoms(
  extractedSymptoms = []
) {
  if (!Array.isArray(extractedSymptoms)) {
    return [];
  }

  return extractedSymptoms
    .map(normalizeExtractedSymptom)
    .filter(Boolean);
}

export function mergeSymptoms({
  assessment,
  extractedSymptoms = [],
  patientMessage = "",
} = {}) {
  const state =
    normalizeAssessment(assessment);

  const existingSymptoms =
    state.symptoms || [];

  const sanitizedSymptoms =
    sanitizeExtractedSymptoms(
      extractedSymptoms
    );

  const acceptedSymptoms =
    rejectHallucinatedSymptoms({
      extractedSymptoms:
        sanitizedSymptoms,
      patientMessage,
      existingSymptoms,
    });

  const symptomsById = new Map(
    existingSymptoms.map((symptom) => [
      symptom.id,
      symptom,
    ])
  );

  for (const incomingSymptom of acceptedSymptoms) {
    const existingSymptom =
      symptomsById.get(
        incomingSymptom.id
      );

    symptomsById.set(
      incomingSymptom.id,
      mergeSingleSymptom(
        existingSymptom,
        incomingSymptom
      )
    );
  }

  let mergedSymptoms =
    Array.from(
      symptomsById.values()
    );

  const previousQuestionAnswer =
    parsePreviousQuestionAnswer({
      assessment: state,
      patientMessage,
    });

  mergedSymptoms =
    applyPreviousQuestionAnswer({
      symptoms: mergedSymptoms,
      previousQuestionAnswer,
    });

  const deniedSymptoms =
    mergedSymptoms
      .filter(
        (symptom) =>
          symptom.present === false
      )
      .map(
        (symptom) => symptom.id
      );

  return {
    ...state,

    symptoms:
      mergedSymptoms,

    deniedSymptoms: [
      ...new Set(deniedSymptoms),
    ],

    metadata: {
      ...state.metadata,
      updatedAt:
        new Date().toISOString(),
    },
  };
}

export function mergeExtractionResult({
  assessment,
  extractionResult = {},
  patientMessage = "",
} = {}) {
  const extractedSymptoms =
    Array.isArray(
      extractionResult.symptoms
    )
      ? extractionResult.symptoms
      : [];

  return mergeSymptoms({
    assessment,
    extractedSymptoms,
    patientMessage,
  });
}

export function getSupportedSymptomIds() {
  return getAllowedSymptomIds();
}