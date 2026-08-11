/*
  RuralCare AI
  Response Validator

  The validator exists because LLMs can ignore prompts.

  It verifies that every AI response is consistent with
  the recorded patient data before it reaches the nurse.
*/

function lower(text) {
  return String(text || "").toLowerCase();
}

function collectText(response) {
  return [
    response.summary || "",
    ...(response.keyFindings || []),
    ...(response.suggestedQuestions || []),
    ...(response.historicalContext || []),
    ...(response.relevantChangesFromPriorAssessments || []),
    ...(response.clinicianAttentionPoints || []),
  ]
    .join(" ")
    .toLowerCase();
}

function collectCurrentText(response) {
  return [response.summary || "", ...(response.keyFindings || []), ...(response.suggestedQuestions || [])]
    .join(" ")
    .toLowerCase();
}

export function validateClinicalResponse(
  response,
  patientData
) {
  const errors = [];

  if (!response || typeof response !== "object" || Array.isArray(response)) {
    return { valid: false, errors: ["Clinical reasoning response must be an object."] };
  }
  if (typeof response.summary !== "string" || !response.summary.trim()) errors.push("Clinical reasoning summary is required.");
  for (const field of ["keyFindings", "suggestedQuestions", "historicalContext", "relevantChangesFromPriorAssessments", "clinicianAttentionPoints"]) {
    if (!Array.isArray(response[field])) errors.push(`${field} must be an array.`);
    else if (response[field].length > 8 || response[field].some((item) => typeof item !== "string" || item.length > 500)) errors.push(`${field} exceeds response limits.`);
  }

  const text = collectText(response);
  const currentText = collectCurrentText(response);

  const temperature = Number(
    patientData?.vitals?.temperature
  );

  const oxygen = Number(
    patientData?.vitals?.oxygen
  );

  /*
  -----------------------------------
  Temperature contradictions
  -----------------------------------
  */

  if (
    Number.isFinite(temperature) &&
    temperature >= 38 &&
    currentText.includes("hypothermia")
  ) {
    errors.push(
      "Contradiction: hypothermia with high temperature."
    );
  }

  if (
    Number.isFinite(temperature) &&
    temperature <= 35 &&
    currentText.includes("hyperthermia")
  ) {
    errors.push(
      "Contradiction: hyperthermia with low temperature."
    );
  }

  /*
  -----------------------------------
  Oxygen contradictions
  -----------------------------------
  */

  if (
    Number.isFinite(oxygen) &&
    oxygen >= 95 &&
    (
      currentText.includes("hypoxia") ||
      currentText.includes("low oxygen")
    )
  ) {
    errors.push(
      "Contradiction: normal oxygen labelled as low."
    );
  }

  /*
  -----------------------------------
  Unsupported diagnoses
  -----------------------------------
  */

  const forbiddenDiagnoses = [
    "malaria",
    "dengue",
    "pneumonia",
    "covid",
    "covid-19",
    "heat stroke",
    "heatstroke",
    "meningitis",
    "sepsis",
    "stroke",
    "heart attack",
    "myocardial infarction",
    "appendicitis",
    "tuberculosis",
  ];

  forbiddenDiagnoses.forEach(
    (diagnosis) => {
      if (text.includes(diagnosis)) {
        errors.push(
          `Unsupported diagnosis detected: ${diagnosis}`
        );
      }
    }
  );

  /*
  -----------------------------------
  Unsupported certainty
  -----------------------------------
  */

  const certaintyWords = [
    "definitely",
    "certainly",
    "confirmed diagnosis",
    "patient has",
    "this is",
    "diagnosis:",
  ];

  certaintyWords.forEach((word) => {
    if (text.includes(word)) {
      errors.push(
        `Unsafe certainty statement: ${word}`
      );
    }
  });

  const treatmentPhrases = ["take medicine", "take medication", "prescribe", "start antibiotics", "recommended treatment", "treat with"];
  treatmentPhrases.forEach((phrase) => {
    if (text.includes(phrase)) errors.push(`Unsafe treatment recommendation: ${phrase}`);
  });

  for (const forbiddenField of ["diagnosis", "medication", "treatment", "triagePriority", "priority"]) {
    if (Object.prototype.hasOwnProperty.call(response || {}, forbiddenField)) errors.push(`Unexpected forbidden field: ${forbiddenField}`);
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/*
Fallback response.

Returned whenever the validator rejects the AI output.
*/

export function buildFallbackSummary(
  patientData,
  triage
) {
  const vitals =
    patientData?.vitals || {};

  const symptoms =
    patientData?.symptoms || [];

  const summary = [];
  const history = Array.isArray(patientData?.patientHistory?.completedAssessments)
    ? patientData.patientHistory.completedAssessments.slice(0, 5)
    : [];

  if (
    Number.isFinite(
      Number(vitals.temperature)
    )
  ) {
    summary.push(
      `Recorded temperature: ${vitals.temperature}°C.`
    );
  }

  if (
    Number.isFinite(
      Number(vitals.oxygen)
    )
  ) {
    summary.push(
      `Recorded oxygen saturation: ${vitals.oxygen}%.`
    );
  }

  if (symptoms.length) {
    summary.push(
      `Reported symptoms: ${symptoms
        .map((s) => s.name || s)
        .join(", ")}.`
    );
  }

  return {
    summary: summary.join(" "),

    keyFindings:
      triage.reasons || [],

    suggestedQuestions: [
      "Can the abnormal vital signs be repeated and confirmed?",
      "When did the symptoms begin?",
      "Has the patient's condition changed since arrival?",
    ],

    historicalContext: history.length > 0
      ? [`${history.length} prior completed assessment${history.length === 1 ? "" : "s"} are available for clinician review.`]
      : [],
    relevantChangesFromPriorAssessments: [],
    clinicianAttentionPoints: history.length > 0 ? ["Review the structured prior assessments alongside the current findings."] : [],

    source: "deterministic-fallback",
  };
}
/*
  Backward-compatible exports for the existing clinical route.
*/

export function validateClinicalReasoningResponse(
  response,
  patientData
) {
  return validateClinicalResponse(
    response,
    patientData
  );
}

export function sanitizeClinicalReasoning(
  response = {}
) {
  const keyFindings = Array.isArray(
    response.keyFindings
  )
    ? response.keyFindings
    : Array.isArray(response.keyConcerns)
      ? response.keyConcerns
      : [];

  return {
    summary:
      typeof response.summary === "string"
        ? response.summary.trim()
        : "",

    keyFindings,

    // Keep compatibility with the existing frontend.
    keyConcerns: keyFindings,

    suggestedQuestions: Array.isArray(
      response.suggestedQuestions
    )
      ? response.suggestedQuestions
      : [],

    historicalContext: Array.isArray(response.historicalContext) ? response.historicalContext : [],
    relevantChangesFromPriorAssessments: Array.isArray(response.relevantChangesFromPriorAssessments) ? response.relevantChangesFromPriorAssessments : [],
    clinicianAttentionPoints: Array.isArray(response.clinicianAttentionPoints) ? response.clinicianAttentionPoints : [],

    source:
      response.source ||
      "validated-local-ai",

    metadata:
      response.metadata || {},
  };
}

export function createFallbackReasoning(
  patientData,
  triageResult
) {
  const fallback =
    buildFallbackSummary(
      patientData,
      triageResult
    );

  const keyFindings = Array.isArray(
    fallback.keyFindings
  )
    ? fallback.keyFindings
    : [];

  return {
    ...fallback,

    keyFindings,

    // Keep compatibility with clinical.js and TriageResult.jsx.
    keyConcerns: keyFindings,

    historicalContext: Array.isArray(fallback.historicalContext) ? fallback.historicalContext : [],
    relevantChangesFromPriorAssessments: Array.isArray(fallback.relevantChangesFromPriorAssessments) ? fallback.relevantChangesFromPriorAssessments : [],
    clinicianAttentionPoints: Array.isArray(fallback.clinicianAttentionPoints) ? fallback.clinicianAttentionPoints : [],

    source:
      "deterministic-fallback",

    metadata: {
      provider:
        "deterministic-fallback",

      validated: false,
      fallbackUsed: true,
    },
  };
}
