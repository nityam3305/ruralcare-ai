import { SYMPTOM_CATALOG } from "../config/symptomCatalog.js";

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

function clampConfidence(value) {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return 0.8;
  }

  return Math.min(1, Math.max(0, value));
}

function normalizeAnsweredInformation(answeredInformation) {
  if (!Array.isArray(answeredInformation)) {
    return [];
  }

  const normalized = [];

  for (const item of answeredInformation) {
    if (typeof item === "string") {
      const field = cleanString(item);

      if (field) {
        normalized.push(field);
      }

      continue;
    }

    if (!isObject(item)) {
      continue;
    }

    const field = cleanString(item.field);

    if (!field) {
      continue;
    }

    normalized.push({
      symptomId:
        cleanString(item.symptomId) || null,

      field,

      value:
        item.value ??
        item.answer ??
        null,
    });
  }

  return normalized;
}

function normalizeAttributes(attributes) {
  if (!isObject(attributes)) {
    return {};
  }

  const normalized = {};

  for (const [key, value] of Object.entries(attributes)) {
    const cleanKey = cleanString(key);

    if (!cleanKey) {
      continue;
    }

    if (
      value === null ||
      value === undefined ||
      value === ""
    ) {
      continue;
    }

    normalized[cleanKey] = value;
  }

  return normalized;
}

function normalizeSymptom(symptom) {
  if (!isObject(symptom)) {
    return null;
  }

  const symptomId = cleanString(symptom.id);

  if (!symptomId) {
    return null;
  }

  const catalogEntry = SYMPTOM_CATALOG[symptomId];

  if (!catalogEntry) {
    return null;
  }

  return {
    id:
      catalogEntry.id ??
      symptomId,

    name:
      catalogEntry.displayName ??
      symptomId,

    present:
      symptom.present !== false,

    duration:
      cleanString(symptom.duration) ||
      null,

    severity:
      cleanString(symptom.severity)
        .toLowerCase() ||
      null,

    confidence:
      clampConfidence(symptom.confidence),

    attributes:
      normalizeAttributes(symptom.attributes),
  };
}

function removeDuplicateSymptoms(symptoms) {
  const symptomMap = new Map();

  for (const symptom of symptoms) {
    const existing = symptomMap.get(symptom.id);

    if (!existing) {
      symptomMap.set(symptom.id, symptom);
      continue;
    }

    symptomMap.set(symptom.id, {
      ...existing,
      ...symptom,

      present:
        typeof symptom.present === "boolean"
          ? symptom.present
          : existing.present,

      duration:
        symptom.duration ??
        existing.duration ??
        null,

      severity:
        symptom.severity ??
        existing.severity ??
        null,

      confidence:
        Math.max(
          existing.confidence ?? 0,
          symptom.confidence ?? 0
        ),

      attributes: {
        ...(isObject(existing.attributes)
          ? existing.attributes
          : {}),

        ...(isObject(symptom.attributes)
          ? symptom.attributes
          : {}),
      },
    });
  }

  return Array.from(symptomMap.values());
}

/**
 * Validates and normalizes the JSON object returned by the language model.
 *
 * The output of this function is safe for the deterministic conversation
 * workflow to consume.
 */
export function validateConversationResponse(response) {
  if (!isObject(response)) {
    throw new Error(
      "Conversation response must be an object."
    );
  }

  const symptoms = [];

  if (Array.isArray(response.symptoms)) {
    for (const symptom of response.symptoms) {
      const normalizedSymptom =
        normalizeSymptom(symptom);

      if (normalizedSymptom) {
        symptoms.push(normalizedSymptom);
      }
    }
  }

  return {
    patientReplyEnglish:
      cleanString(response.patientReplyEnglish),

    symptoms:
      removeDuplicateSymptoms(symptoms),

    answeredInformation:
      normalizeAnsweredInformation(
        response.answeredInformation
      ),

    conversationComplete:
      response.conversationComplete === true,

    confidence:
      clampConfidence(response.confidence),
  };
}