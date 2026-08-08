import {
  SYMPTOM_CATALOG,
} from "../config/symptomCatalog.js";

import {
  normalizeClinicalText,
  splitClinicalClauses,
} from "../utils/textNormalizer.js";
import { applyEvidenceState, createEvidence } from "./symptomEvidence.js";

const NEGATION_PATTERNS = [
  "no",
  "not",
  "never",
  "without",
  "do not",
  "don't",
  "did not",
  "didn't",
  "does not",
  "doesn't",
  "cannot",
  "can't",
  "denies",
  "denied",
];

const SEVERITY_PATTERNS = {
  mild: [
    "mild",
    "slight",
    "little",
    "not severe",
  ],

  moderate: [
    "moderate",
    "medium",
    "manageable",
  ],

  severe: [
    "severe",
    "very bad",
    "extreme",
    "intense",
    "unbearable",
    "worst",
  ],
};

function cleanString(value) {
  return typeof value === "string"
    ? value.trim()
    : "";
}

function escapeRegExp(value) {
  return value.replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&"
  );
}

function containsPhrase(
  text,
  phrase
) {
  const normalizedPhrase =
    normalizeClinicalText(phrase);

  if (!normalizedPhrase) {
    return false;
  }

  const pattern =
    new RegExp(
      `(^|\\s)${escapeRegExp(
        normalizedPhrase
      )}(?=\\s|$)`,
      "i"
    );

  return pattern.test(text);
}

function findPhraseIndex(
  text,
  phrase
) {
  const normalizedPhrase =
    normalizeClinicalText(phrase);

  return text.indexOf(
    normalizedPhrase
  );
}

function isNegated(
  text,
  alias
) {
  if (containsPhrase(text, "not")) {
    return true;
  }

  const aliasIndex =
    findPhraseIndex(
      text,
      alias
    );

  if (aliasIndex < 0) {
    return false;
  }

  const precedingText =
    text
      .slice(
        Math.max(
          0,
          aliasIndex - 45
        ),
        aliasIndex
      )
      .trim();

  return NEGATION_PATTERNS.some(
    (pattern) => {
      const expression =
        new RegExp(
          `(?:^|\\s)${escapeRegExp(
            pattern
          )}(?:\\s+\\w+){0,3}\\s*$`,
          "i"
        );

      return expression.test(
        precedingText
      );
    }
  );
}

function extractDuration(text) {
  const durationPatterns = [
    /\b(?:for|since)\s+(\d+\s*(?:minute|minutes|hour|hours|day|days|week|weeks|month|months|year|years))\b/i,

    /\b(\d+\s*(?:minute|minutes|hour|hours|day|days|week|weeks|month|months|year|years))\b/i,

    /\b(?:for|since)\s+(today|yesterday|last night|this morning|this evening)\b/i,

    /\b(a few\s+(?:minutes|hours|days|weeks|months))\b/i,

    /\b(one|two|three|four|five|six|seven|eight|nine|ten)\s+(minute|minutes|hour|hours|day|days|week|weeks|month|months|year|years)\b/i,
  ];

  for (
    const pattern of
    durationPatterns
  ) {
    const match =
      text.match(pattern);

    if (match) {
      if (
        match[1] &&
        match[2]
      ) {
        return `${match[1]} ${match[2]}`;
      }

      return match[1] || match[0];
    }
  }

  return null;
}

function extractSeverity(text) {
  for (
    const [
      severity,
      phrases,
    ] of Object.entries(
      SEVERITY_PATTERNS
    )
  ) {
    const matched =
      phrases.some(
        (phrase) =>
          containsPhrase(
            text,
            phrase
          )
      );

    if (matched) {
      return severity;
    }
  }

  const numericMatch =
    text.match(
      /\b(\d{1,2})\s*(?:\/|out of)\s*10\b/i
    );

  if (numericMatch) {
    const score =
      Number(
        numericMatch[1]
      );

    if (
      Number.isFinite(score) &&
      score >= 0 &&
      score <= 10
    ) {
      if (score <= 3) {
        return "mild";
      }

      if (score <= 6) {
        return "moderate";
      }

      return "severe";
    }
  }

  return null;
}

function extractSymptomAttributes(
  symptomId,
  text
) {
  const attributes = {};

  if (
    symptomId === "cough"
  ) {
    if (
      /\b(dry cough|dry)\b/i.test(
        text
      )
    ) {
      attributes.type = "dry";
    }

    if (
      /\b(wet cough|mucus|phlegm|productive)\b/i.test(
        text
      )
    ) {
      attributes.type =
        "productive";
    }

    if (
      /\b(blood|bloody|coughing up blood)\b/i.test(
        text
      )
    ) {
      attributes.blood =
        true;
    }
  }

  if (
    symptomId === "vomiting"
  ) {
    const countMatch =
      text.match(
        /\b(\d+)\s*(?:times?|episodes?)\b/i
      );

    if (countMatch) {
      attributes.count =
        Number(
          countMatch[1]
        );
    }
  }

  if (
    symptomId === "diarrhea"
  ) {
    const frequencyMatch =
      text.match(
        /\b(\d+)\s*(?:times?|episodes?)\b/i
      );

    if (frequencyMatch) {
      attributes.frequency =
        Number(
          frequencyMatch[1]
        );
    }
  }

  if (
    symptomId === "dizziness"
  ) {
    if (
      /\b(fainted|fainting|passed out|fell|fallen)\b/i.test(
        text
      )
    ) {
      attributes.falls =
        true;
    }
  }

  if (
    symptomId ===
    "abdominalPain"
  ) {
    const locations = [
      "upper abdomen",
      "lower abdomen",
      "right side",
      "left side",
      "middle",
      "stomach",
      "belly",
    ];

    const location =
      locations.find(
        (candidate) =>
          containsPhrase(
            text,
            candidate
          )
      );

    if (location) {
      attributes.location =
        location;
    }
  }

  return attributes;
}

function calculateConfidence({
  alias,
  duration,
  severity,
  negated,
}) {
  let confidence = 0.75;

  if (
    alias.split(" ").length > 1
  ) {
    confidence += 0.08;
  }

  if (duration) {
    confidence += 0.05;
  }

  if (severity) {
    confidence += 0.05;
  }

  if (negated) {
    confidence += 0.04;
  }

  return Math.min(
    Number(
      confidence.toFixed(2)
    ),
    0.97
  );
}

function createSymptom({
  catalogEntry,
  alias,
  text,
  originalText,
  messageId,
  timestamp,
}) {
  const negated =
    isNegated(
      text,
      alias
    );

  const duration =
    extractDuration(text);

  const severity =
    extractSeverity(text);

  const attributes =
    extractSymptomAttributes(
      catalogEntry.id,
      text
    );

  const symptom = {
    id:
      catalogEntry.id,

    name:
      catalogEntry.displayName,

    present:
      !negated,

    duration,

    severity,

    confidence:
      calculateConfidence({
        alias,
        duration,
        severity,
        negated,
      }),

    verified: false,

    source: "deterministic",

    attributes,
  };
  return applyEvidenceState(symptom, createEvidence({
    symptomId: symptom.id,
    present: symptom.present,
    origin: "patient",
    extractionMethod: "deterministic",
    originalText,
    normalizedText: normalizeClinicalText(originalText),
    messageId,
    timestamp,
    confidence: symptom.confidence,
  }));
}

function mergeSymptoms(
  existingSymptoms,
  extractedSymptoms
) {
  const symptomMap =
    new Map();

  for (
    const symptom of
    existingSymptoms
  ) {
    if (
      symptom &&
      typeof symptom ===
        "object" &&
      symptom.id
    ) {
      symptomMap.set(
        symptom.id,
        {
          ...symptom,
          attributes: {
            ...(
              symptom.attributes ||
              {}
            ),
          },
        }
      );
    }
  }

  for (
    const symptom of
    extractedSymptoms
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

        duration:
          symptom.duration ||
          existing.duration ||
          null,

        severity:
          symptom.severity ||
          existing.severity ||
          null,

        confidence:
          Math.max(
            Number(
              existing.confidence ||
                0
            ),
            Number(
              symptom.confidence ||
                0
            )
          ),

        attributes: {
          ...(
            existing.attributes ||
            {}
          ),

          ...(
            symptom.attributes ||
            {}
          ),
        },

        verified:
          existing.verified ===
            true ||
          symptom.verified ===
            true,
      }
    );
  }

  return Array.from(
    symptomMap.values()
  );
}

/**
 * Extracts symptoms from an English patient message.
 *
 * This module performs deterministic extraction only.
 * A translated English message should be supplied when
 * the patient speaks another language.
 */
export function extractSymptoms({
  patientMessage,
  existingSymptoms = [],
  messageId = null,
  timestamp = null,
}) {
  const normalizedMessage =
    normalizeClinicalText(
      patientMessage
    );

  if (!normalizedMessage) {
    return {
      extractedSymptoms: [],
      mergedSymptoms:
        Array.isArray(
          existingSymptoms
        )
          ? existingSymptoms
          : [],
    };
  }

  const extractedById =
    new Map();

  for (const clause of splitClinicalClauses(patientMessage)) {
    for (const catalogEntry of Object.values(SYMPTOM_CATALOG)) {
      const matchedAlias = catalogEntry.aliases
        .map(normalizeClinicalText)
        .sort((first, second) => second.length - first.length)
        .find((alias) => containsPhrase(clause, alias));

      if (!matchedAlias) continue;

      extractedById.set(catalogEntry.id, createSymptom({
        catalogEntry,
        alias: matchedAlias,
        text: clause,
        originalText: patientMessage,
        messageId,
        timestamp,
      }));
    }
  }

  const extractedSymptoms = Array.from(extractedById.values());

  const safeExistingSymptoms =
    Array.isArray(
      existingSymptoms
    )
      ? existingSymptoms
      : [];

  return {
    extractedSymptoms,

    mergedSymptoms:
      mergeSymptoms(
        safeExistingSymptoms,
        extractedSymptoms
      ),
  };
}

/**
 * Adds deterministic findings omitted by the model. An explicit model
 * assertion always wins for the same catalog ID, especially a denial.
 */
export function augmentWithDeterministicSymptoms({
  patientMessage,
  symptoms = [],
  messageId = null,
  timestamp = null,
}) {
  const result = Array.isArray(symptoms) ? symptoms.map((symptom) => ({
    ...symptom,
    attributes: { ...(symptom?.attributes || {}) },
  })) : [];
  const assertedIds = new Set(result.map((symptom) => symptom?.id).filter(Boolean));
  const { extractedSymptoms } = extractSymptoms({ patientMessage, messageId, timestamp });

  for (const symptom of extractedSymptoms) {
    if (!assertedIds.has(symptom.id)) {
      result.push(symptom);
      assertedIds.add(symptom.id);
    }
  }

  return result;
}

export function findSymptomById(
  symptomId
) {
  return (
    SYMPTOM_CATALOG[
      symptomId
    ] || null
  );
}
