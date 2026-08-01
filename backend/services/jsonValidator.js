import {
  SYMPTOM_CATALOG,
} from "../config/symptomCatalog.js";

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
  const numericValue =
    Number(value);

  if (
    !Number.isFinite(
      numericValue
    )
  ) {
    return 0.8;
  }

  return Math.min(
    1,
    Math.max(
      0,
      numericValue
    )
  );
}

function normalizeLanguage(value) {
  const language =
    cleanString(value);

  return language || "English";
}

function normalizeOptionalText(value) {
  const text =
    cleanString(value);

  if (!text) {
    return null;
  }

  const normalized =
    text.toLowerCase();

  const emptyValues = new Set([
    "unknown",
    "not known",
    "not provided",
    "not mentioned",
    "unspecified",
    "none",
    "null",
    "n/a",
    "na",
  ]);

  if (
    emptyValues.has(
      normalized
    )
  ) {
    return null;
  }

  return text;
}

function normalizeSeverity(value) {
  const severity =
    normalizeOptionalText(
      value
    );

  if (!severity) {
    return null;
  }

  const normalized =
    severity.toLowerCase();

  const allowed = new Set([
    "mild",
    "moderate",
    "severe",
  ]);

  return allowed.has(
    normalized
  )
    ? normalized
    : null;
}

function normalizeAnsweredValue(
  value
) {
  if (
    value === true ||
    value === false
  ) {
    return value;
  }

  if (
    typeof value === "number" &&
    Number.isFinite(value)
  ) {
    return value;
  }

  if (
    typeof value === "string"
  ) {
    return normalizeOptionalText(
      value
    );
  }

  return null;
}

function normalizeAnsweredInformation(
  answeredInformation
) {
  if (
    !Array.isArray(
      answeredInformation
    )
  ) {
    return [];
  }

  const normalized = [];

  for (
    const item of
    answeredInformation
  ) {
    if (
      typeof item ===
      "string"
    ) {
      /*
       * A field name by itself has no verified value,
       * so do not mark it as answered.
       */
      continue;
    }

    if (!isObject(item)) {
      continue;
    }

    const field =
      cleanString(
        item.field
      );

    if (!field) {
      continue;
    }

    const value =
      normalizeAnsweredValue(
        item.value ??
        item.answer
      );

    if (
      value === null ||
      value === undefined ||
      value === ""
    ) {
      continue;
    }

    normalized.push({
      symptomId:
        cleanString(
          item.symptomId
        ) ||
        null,

      field,

      value,
    });
  }

  return normalized;
}

function normalizeAttributes(
  attributes
) {
  if (!isObject(attributes)) {
    return {};
  }

  const normalized = {};

  for (
    const [key, value] of
    Object.entries(attributes)
  ) {
    const cleanKey =
      cleanString(key);

    if (!cleanKey) {
      continue;
    }

    const normalizedValue =
      normalizeAnsweredValue(
        value
      );

    if (
      normalizedValue === null ||
      normalizedValue ===
        undefined ||
      normalizedValue === ""
    ) {
      continue;
    }

    normalized[cleanKey] =
      normalizedValue;
  }

  return normalized;
}

function normalizeSymptomId(
  value
) {
  const originalId =
    cleanString(value);

  if (!originalId) {
    return "";
  }

  if (
    SYMPTOM_CATALOG[
      originalId
    ]
  ) {
    return originalId;
  }

  const normalizedId =
    originalId
      .replace(
        /[_\s-]+(.)?/g,
        (_, character) =>
          character
            ? character.toUpperCase()
            : ""
      )
      .replace(
        /^[A-Z]/,
        (character) =>
          character.toLowerCase()
      );

  return (
    SYMPTOM_CATALOG[
      normalizedId
    ]
      ? normalizedId
      : ""
  );
}

function normalizeSymptom(
  symptom
) {
  if (!isObject(symptom)) {
    return null;
  }

  const symptomId =
    normalizeSymptomId(
      symptom.id
    );

  if (!symptomId) {
    return null;
  }

  const catalogEntry =
    SYMPTOM_CATALOG[
      symptomId
    ];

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
      normalizeOptionalText(
        symptom.duration
      ),

    severity:
      normalizeSeverity(
        symptom.severity
      ),

    confidence:
      clampConfidence(
        symptom.confidence
      ),

    attributes:
      normalizeAttributes(
        symptom.attributes
      ),
  };
}

function removeDuplicateSymptoms(
  symptoms
) {
  const symptomMap =
    new Map();

  for (
    const symptom of
    symptoms
  ) {
    const existing =
      symptomMap.get(
        symptom.id
      );

    if (!existing) {
      symptomMap.set(
        symptom.id,
        symptom
      );

      continue;
    }

    symptomMap.set(
      symptom.id,
      {
        ...existing,
        ...symptom,

        present:
          typeof symptom.present ===
          "boolean"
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
            existing.confidence ??
              0,

            symptom.confidence ??
              0
          ),

        attributes: {
          ...(
            isObject(
              existing.attributes
            )
              ? existing.attributes
              : {}
          ),

          ...(
            isObject(
              symptom.attributes
            )
              ? symptom.attributes
              : {}
          ),
        },
      }
    );
  }

  return Array.from(
    symptomMap.values()
  );
}

export function validateConversationResponse(
  response
) {
  if (!isObject(response)) {
    throw new Error(
      "Conversation response must be an object."
    );
  }

  const symptoms = [];

  if (
    Array.isArray(
      response.symptoms
    )
  ) {
    for (
      const symptom of
      response.symptoms
    ) {
      const normalizedSymptom =
        normalizeSymptom(
          symptom
        );

      if (
        normalizedSymptom
      ) {
        symptoms.push(
          normalizedSymptom
        );
      }
    }
  }

  return {
    detectedLanguage:
      normalizeLanguage(
        response.detectedLanguage
      ),

    patientReplyEnglish:
      cleanString(
        response.patientReplyEnglish
      ),

    symptoms:
      removeDuplicateSymptoms(
        symptoms
      ),

    answeredInformation:
      normalizeAnsweredInformation(
        response.answeredInformation
      ),

    conversationComplete:
      response
        .conversationComplete ===
      true,

    confidence:
      clampConfidence(
        response.confidence
      ),
  };
}