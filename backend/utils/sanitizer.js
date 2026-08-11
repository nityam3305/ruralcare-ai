function cleanString(value) {
  return typeof value === "string"
    ? value.trim()
    : "";
}

function cleanStringArray(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map(cleanString)
    .filter(Boolean)
    .map((item) => item.slice(0, 500))
    .slice(0, 8);
}

function normalize(value) {
  return cleanString(value).toLowerCase();
}

function containsAny(text, phrases) {
  const normalizedText = normalize(text);

  return phrases.some((phrase) =>
    normalizedText.includes(
      phrase.toLowerCase()
    )
  );
}

function symptomWasReported(
  symptoms = [],
  keywords = []
) {
  return symptoms.some((symptom) => {
    const name = normalize(
      symptom?.name
    );

    return keywords.some((keyword) =>
      name.includes(
        keyword.toLowerCase()
      )
    );
  });
}

function symptomNeedsVerification(
  symptoms = [],
  keywords = []
) {
  return symptoms.some((symptom) => {
    const name = normalize(
      symptom?.name
    );

    const confidence = normalize(
      symptom?.confidence
    );

    const matches = keywords.some(
      (keyword) =>
        name.includes(
          keyword.toLowerCase()
        )
    );

    const uncertain =
      confidence.includes("verify") ||
      confidence.includes("uncertain") ||
      confidence.includes("low confidence");

    return matches && uncertain;
  });
}

function removeUnsupportedStatements(
  statements,
  forbiddenPhrases
) {
  return cleanStringArray(statements).filter(
    (statement) =>
      !containsAny(
        statement,
        forbiddenPhrases
      )
  );
}

function replaceUncertainBreathingLanguage(
  text,
  breathingNeedsVerification
) {
  if (
    !breathingNeedsVerification ||
    !text
  ) {
    return text;
  }

  return text
    .replace(
      /breathing difficulty requiring immediate attention/gi,
      "Breathing difficulty was reported with uncertainty and requires nurse verification"
    )
    .replace(
      /breathing difficulty requires urgent assessment/gi,
      "Breathing difficulty was reported with uncertainty and requires urgent nurse verification"
    )
    .replace(
      /patient presents with breathing difficulty/gi,
      "patient has an uncertain report of breathing difficulty"
    );
}

export function sanitizeClinicalReasoning({
  reasoning,
  patient,
  vitals,
  symptoms,
  triageResult,
}) {
  const oxygen = Number(
    vitals?.oxygen
  );

  const systolic = Number(
    vitals?.systolic
  );

  const diastolic = Number(
    vitals?.diastolic
  );

  const breathingKeywords = [
    "breathing difficulty",
    "difficulty breathing",
    "shortness of breath",
    "breathlessness",
  ];

  const chestPainKeywords = [
    "chest pain",
    "chest discomfort",
  ];

  const breathingReported =
    symptomWasReported(
      symptoms,
      breathingKeywords
    );

  const breathingNeedsVerification =
    symptomNeedsVerification(
      symptoms,
      breathingKeywords
    );

  const chestPainReported =
    symptomWasReported(
      symptoms,
      chestPainKeywords
    );

  const bloodPressureAvailable =
    Number.isFinite(systolic) &&
    Number.isFinite(diastolic);

  const forbiddenClaims = [
    "possible infection",
    "potential infection",
    "respiratory infection",
    "viral illness",
    "bacterial illness",
    "pneumonia",
    "asthma",
    "heart attack",
    "stroke",
    "tuberculosis",
    "malaria",
    "dengue",
    "covid",
    "respiratory distress",
    "severe hypoxia",
    "likely diagnosis",
    "possible diagnosis",
    "underlying disease",
  ];
  const historicalForbiddenClaims = [
    ...forbiddenClaims,
    "take medicine",
    "take medication",
    "prescribe",
    "recommended treatment",
  ];

  if (
    Number.isFinite(oxygen) &&
    oxygen >= 94
  ) {
    forbiddenClaims.push(
      "low oxygen",
      "low oxygen saturation",
      "reduced oxygen",
      "hypoxia",
      "hypoxemia",
      "oxygen compromise",
      "respiratory compromise"
    );
  }

  if (bloodPressureAvailable) {
    forbiddenClaims.push(
      "blood pressure unavailable",
      "unavailable blood pressure",
      "blood pressure not recorded",
      "missing blood pressure",
      "unknown blood pressure"
    );
  }

  if (!breathingReported) {
    forbiddenClaims.push(
      "breathing difficulty",
      "difficulty breathing",
      "shortness of breath",
      "breathlessness"
    );
  }

  if (!chestPainReported) {
    forbiddenClaims.push(
      "chest pain",
      "chest discomfort"
    );
  }

  let summary =
    replaceUncertainBreathingLanguage(
      cleanString(
        reasoning?.summary
      ),
      breathingNeedsVerification
    );

  if (
    containsAny(
      summary,
      forbiddenClaims
    )
  ) {
    summary = "";
  }

  let keyConcerns =
    removeUnsupportedStatements(
      reasoning?.keyConcerns,
      forbiddenClaims
    ).map((concern) =>
      replaceUncertainBreathingLanguage(
        concern,
        breathingNeedsVerification
      )
    );

  let suggestedQuestions =
    removeUnsupportedStatements(
      reasoning?.suggestedQuestions,
      [
        "travel history",
        "recent travel",
        "infectious exposure",
        "exposure to someone",
        "family history",
        "possible infection",
        "respiratory infection",
      ]
    );

  if (!chestPainReported) {
    suggestedQuestions =
      suggestedQuestions.filter(
        (question) =>
          !containsAny(
            question,
            [
              "chest pain",
              "chest discomfort",
            ]
          )
      );
  }

  if (
    breathingReported &&
    breathingNeedsVerification
  ) {
    const verificationConcern =
      "Breathing difficulty was reported with uncertainty and requires nurse verification.";

    if (
      !keyConcerns.some(
        (concern) =>
          normalize(concern).includes(
            "breathing difficulty"
          )
      )
    ) {
      keyConcerns.unshift(
        verificationConcern
      );
    }

    const confirmationQuestion =
      "Can the nurse confirm whether the patient is currently experiencing breathing difficulty?";

    if (
      !suggestedQuestions.some(
        (question) =>
          normalize(question).includes(
            "confirm"
          ) &&
          normalize(question).includes(
            "breathing"
          )
      )
    ) {
      suggestedQuestions.unshift(
        confirmationQuestion
      );
    }
  }

  if (
    breathingReported &&
    !suggestedQuestions.some(
      (question) =>
        containsAny(
          question,
          [
            "when did",
            "how long",
            "worsened",
            "getting worse",
          ]
        )
    )
  ) {
    suggestedQuestions.push(
      "When did the breathing difficulty begin, and has it worsened?"
    );
  }

  if (
    keyConcerns.length === 0
  ) {
    keyConcerns =
      Array.isArray(
        triageResult?.reasons
      ) &&
      triageResult.reasons.length > 0
        ? triageResult.reasons
        : [
            "Review the recorded symptoms and vital signs directly.",
          ];
  }

  if (
    suggestedQuestions.length === 0
  ) {
    suggestedQuestions = [
      "When did the reported symptoms begin?",
      "Have the symptoms changed or worsened?",
      "Have the patient's vital signs been rechecked?",
    ];
  }

  if (!summary) {
    summary =
      `The deterministic safety engine classified this assessment as ${triageResult?.priority || "Unknown"}. ` +
      "The nurse should review the recorded symptoms and vital signs and verify any uncertain findings.";
  }

  return {
    summary,

    keyConcerns,

    suggestedQuestions,

    historicalContext: removeUnsupportedStatements(reasoning?.historicalContext, historicalForbiddenClaims),

    relevantChangesFromPriorAssessments: removeUnsupportedStatements(reasoning?.relevantChangesFromPriorAssessments, historicalForbiddenClaims),

    clinicianAttentionPoints: removeUnsupportedStatements(reasoning?.clinicianAttentionPoints, historicalForbiddenClaims),

    metadata: {
      patientName:
        cleanString(
          patient?.patientName
        ) || "Unknown patient",

      sanitized: true,

      breathingReported,

      breathingNeedsVerification,

      chestPainReported,
    },
  };
}

export function createFallbackReasoning(
  triageResult,
  patientHistory = null
) {
  const priorCount = Array.isArray(patientHistory?.completedAssessments)
    ? Math.min(5, patientHistory.completedAssessments.length)
    : 0;
  return {
    summary:
      "Local AI clinical reasoning is currently unavailable. The deterministic triage result remains active for professional review.",

    keyConcerns:
      Array.isArray(
        triageResult?.reasons
      ) &&
      triageResult.reasons.length > 0
        ? triageResult.reasons
        : [
            "Review the recorded symptoms and vital signs directly.",
          ],

    suggestedQuestions: [
      "When did the reported symptoms begin?",
      "Have the symptoms changed or worsened?",
      "Have the patient's vital signs been rechecked?",
    ],

    historicalContext: priorCount > 0
      ? [`${priorCount} prior completed assessment${priorCount === 1 ? "" : "s"} are available for clinician review.`]
      : [],

    relevantChangesFromPriorAssessments: [],

    clinicianAttentionPoints: priorCount > 0
      ? ["Review the structured prior assessments separately from the current findings."]
      : [],

    metadata: {
      sanitized: false,
      fallback: true,
    },
  };
}
