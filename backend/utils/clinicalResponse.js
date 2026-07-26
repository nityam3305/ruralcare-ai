function cleanStringArray(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((item) => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

function containsAny(text, phrases) {
  const normalized = String(text || "").toLowerCase();

  return phrases.some((phrase) =>
    normalized.includes(phrase)
  );
}

export function sanitizeClinicalResponse({
  reasoning,
  vitals,
  triageResult,
}) {
  const oxygen = Number(vitals?.oxygen);

  const hasBloodPressure =
    String(vitals?.systolic ?? "").trim() !== "" &&
    String(vitals?.diastolic ?? "").trim() !== "";

  const forbiddenPhrases = [];

  if (Number.isFinite(oxygen) && oxygen >= 94) {
    forbiddenPhrases.push(
      "low oxygen",
      "low oxygen saturation",
      "reduced oxygen",
      "hypoxia",
      "hypoxemia",
      "oxygen compromise"
    );
  }

  if (hasBloodPressure) {
    forbiddenPhrases.push(
      "blood pressure unavailable",
      "unavailable blood pressure",
      "blood pressure not recorded",
      "missing blood pressure",
      "unknown blood pressure"
    );
  }

  const keyConcerns = cleanStringArray(
    reasoning?.keyConcerns
  ).filter(
    (concern) =>
      !containsAny(concern, forbiddenPhrases)
  );

  let summary =
    typeof reasoning?.summary === "string"
      ? reasoning.summary.trim()
      : "";

  if (containsAny(summary, forbiddenPhrases)) {
    summary = "";
  }

  const suggestedQuestions = cleanStringArray(
    reasoning?.suggestedQuestions
  );

  return {
    summary:
      summary ||
      `The deterministic safety engine classified this assessment as ${triageResult.priority}. The nurse should review the supplied symptoms and vital signs.`,

    keyConcerns:
      keyConcerns.length > 0
        ? keyConcerns
        : triageResult.reasons || [],

    suggestedQuestions:
      suggestedQuestions.length > 0
        ? suggestedQuestions
        : [
            "When did the reported symptoms begin?",
            "Have the symptoms worsened or changed?",
            "Have the patient's vital signs been rechecked?",
          ],
  };
}

export function createFallbackReasoning(
  triageResult
) {
  return {
    summary:
      "Local AI clinical reasoning is currently unavailable. The deterministic triage result remains active for clinical review.",

    keyConcerns: triageResult.reasons || [],

    suggestedQuestions: [
      "Confirm when the reported symptoms began.",
      "Verify whether the symptoms are worsening.",
      "Repeat any concerning vital-sign measurement.",
    ],
  };
}