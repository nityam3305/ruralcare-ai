import {
  BREATHING_DIFFICULTY_KEYWORDS,
  CRITICAL_SYMPTOM_KEYWORDS,
  PRIORITIES,
  PRIORITY_RANK,
  TRIAGE_THRESHOLDS,
} from "../config/constants.js";

/*
  RuralCare AI — Deterministic Safety Engine

  Important:
  - This engine does not diagnose.
  - AI does not assign or change priority.
  - Every priority is produced by explicit rules.
  - Categories follow an ABCDE-style emergency
    assessment structure.
  - Threshold values continue to come from
    config/constants.js.
*/

const CLINICAL_CATEGORIES = Object.freeze({
  AIRWAY: "AIRWAY",
  BREATHING: "BREATHING",
  CIRCULATION: "CIRCULATION",
  DISABILITY: "DISABILITY",
  EXPOSURE: "EXPOSURE",
  GENERAL_DANGER_SIGNS:
    "GENERAL_DANGER_SIGNS",
});

const GUIDANCE_BASIS =
  "Evidence-based emergency safety rule configured for this prototype. This is not a diagnosis or an official WHO-certified decision.";

function normalizeText(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

/*
  Number("") returns 0 in JavaScript.

  That can accidentally trigger rules such as
  critically low heart rate or blood pressure
  when a field was actually left empty.

  This helper returns null for missing or invalid
  values instead.
*/
function parseClinicalNumber(value) {
  if (
    value === undefined ||
    value === null ||
    value === ""
  ) {
    return null;
  }

  const parsed = Number(value);

  return Number.isFinite(parsed)
    ? parsed
    : null;
}

function isRecordedNumber(value) {
  return Number.isFinite(value);
}

function normalizeSymptoms(symptoms = []) {
  if (!Array.isArray(symptoms)) {
    return [];
  }

  return symptoms
    .map((symptom) => {
      if (
        typeof symptom === "string"
      ) {
        return {
          name: normalizeText(symptom),
          confidence: "",
          confirmed: true,
        };
      }

      const verificationStatus =
        normalizeText(
          symptom?.verificationStatus
        );

      const rejected =
        symptom?.present === false ||
        symptom?.confirmed === false ||
        verificationStatus ===
          "rejected" ||
        verificationStatus ===
          "removed";

      return {
        name: normalizeText(
          symptom?.name ??
            symptom?.symptom ??
            symptom?.label
        ),

        confidence: normalizeText(
          symptom?.confidence
        ),

        confirmed: !rejected,
      };
    })
    .filter(
      (symptom) =>
        symptom.name &&
        symptom.confirmed
    );
}

function containsKeyword(
  symptoms,
  keywords
) {
  return symptoms.some((symptom) =>
    keywords.some((keyword) =>
      symptom.name.includes(
        normalizeText(keyword)
      )
    )
  );
}

function findMatchingSymptoms(
  symptoms,
  keywords
) {
  return symptoms
    .filter((symptom) =>
      keywords.some((keyword) =>
        symptom.name.includes(
          normalizeText(keyword)
        )
      )
    )
    .map((symptom) => symptom.name);
}

function symptomRequiresVerification(
  symptoms,
  keywords
) {
  return symptoms.some((symptom) => {
    const matchingName =
      keywords.some((keyword) =>
        symptom.name.includes(
          normalizeText(keyword)
        )
      );

    const uncertain =
      symptom.confidence.includes(
        "verify"
      ) ||
      symptom.confidence.includes(
        "uncertain"
      ) ||
      symptom.confidence.includes(
        "low confidence"
      );

    return (
      matchingName && uncertain
    );
  });
}

function createVitalEvidence({
  label,
  value,
  unit,
}) {
  return {
    type: "vital-sign",
    label,
    value,
    unit,
    displayValue: `${value}${unit}`,
  };
}

function createSymptomEvidence(
  symptoms
) {
  return {
    type: "reported-symptom",
    label: "Reported symptom",
    value: symptoms,
    unit: null,
    displayValue: symptoms.join(", "),
  };
}

const TRIAGE_RULES = [
  {
    id: "CRITICAL_SUDDEN_SEVERE_HEADACHE",
    title: "Sudden severe headache",
    priority: PRIORITIES.CRITICAL,
    clinicalCategory: CLINICAL_CATEGORIES.GENERAL_DANGER_SIGNS,
    legacyCategory: "symptoms",
    check: ({ suddenSevereHeadache }) => suddenSevereHeadache,
    buildResult: () => ({
      observedValue: "Severe headache with sudden onset", unit: null,
      operator: "reported", threshold: "severe and sudden onset",
      reason: "A severe headache with sudden onset was reported.",
      evidence: createSymptomEvidence(["severe headache", "sudden onset"]),
      recommendedAction: "Obtain immediate assessment by a qualified healthcare professional.",
    }),
  },
  /*
    ==================================================
    BREATHING
    ==================================================
  */

  {
    id: "CRITICAL_LOW_OXYGEN",

    title:
      "Critically low oxygen saturation",

    priority: PRIORITIES.CRITICAL,

    clinicalCategory:
      CLINICAL_CATEGORIES.BREATHING,

    legacyCategory: "oxygen",

    check: ({ oxygen }) =>
      isRecordedNumber(oxygen) &&
      oxygen <
        TRIAGE_THRESHOLDS.oxygen
          .criticalBelow,

    buildResult: ({ oxygen }) => ({
      observedValue: oxygen,
      unit: "%",
      operator: "<",

      threshold:
        TRIAGE_THRESHOLDS.oxygen
          .criticalBelow,

      reason:
        `Oxygen saturation is critically low at ${oxygen}%.`,

      evidence:
        createVitalEvidence({
          label:
            "Oxygen saturation",
          value: oxygen,
          unit: "%",
        }),

      recommendedAction:
        "Repeat the oxygen measurement, verify probe placement, assess breathing immediately, and obtain urgent clinician review.",
    }),
  },

  {
    id:
      "CRITICAL_BREATHING_WITH_LOW_OXYGEN",

    title:
      "Breathing difficulty with reduced oxygen",

    priority: PRIORITIES.CRITICAL,

    clinicalCategory:
      CLINICAL_CATEGORIES.BREATHING,

    legacyCategory: "respiratory",

    check: ({
      breathingDifficulty,
      oxygen,
    }) =>
      breathingDifficulty &&
      isRecordedNumber(oxygen) &&
      oxygen <
        TRIAGE_THRESHOLDS.oxygen
          .urgentBelow,

    buildResult: ({
      oxygen,
      breathingNeedsVerification,
    }) => ({
      observedValue: oxygen,
      unit: "%",
      operator: "<",

      threshold:
        TRIAGE_THRESHOLDS.oxygen
          .urgentBelow,

      reason:
        breathingNeedsVerification
          ? "Breathing difficulty was reported with uncertainty alongside reduced oxygen saturation and requires immediate nurse verification."
          : "Breathing difficulty was reported alongside reduced oxygen saturation.",

      evidence:
        createVitalEvidence({
          label:
            "Oxygen saturation with reported breathing difficulty",
          value: oxygen,
          unit: "%",
        }),

      recommendedAction:
        "Assess airway and breathing immediately, repeat oxygen saturation, verify the reported symptom, and obtain urgent clinician review.",
    }),
  },

  {
    id:
      "CRITICAL_HIGH_RESPIRATORY_RATE",

    title:
      "Critically elevated respiratory rate",

    priority: PRIORITIES.CRITICAL,

    clinicalCategory:
      CLINICAL_CATEGORIES.BREATHING,

    legacyCategory: "respiratory",

    check: ({ respiratoryRate }) =>
      isRecordedNumber(
        respiratoryRate
      ) &&
      respiratoryRate >
        TRIAGE_THRESHOLDS
          .respiratoryRate
          .criticalAbove,

    buildResult: ({
      respiratoryRate,
    }) => ({
      observedValue:
        respiratoryRate,

      unit: "/min",
      operator: ">",

      threshold:
        TRIAGE_THRESHOLDS
          .respiratoryRate
          .criticalAbove,

      reason:
        `Respiratory rate is critically elevated at ${respiratoryRate}/min.`,

      evidence:
        createVitalEvidence({
          label:
            "Respiratory rate",
          value: respiratoryRate,
          unit: "/min",
        }),

      recommendedAction:
        "Repeat the respiratory-rate measurement, assess breathing effort and mental status, and obtain immediate clinician review.",
    }),
  },

  {
    id: "URGENT_LOW_OXYGEN",

    title:
      "Reduced oxygen saturation",

    priority: PRIORITIES.URGENT,

    clinicalCategory:
      CLINICAL_CATEGORIES.BREATHING,

    legacyCategory: "oxygen",

    check: ({ oxygen }) =>
      isRecordedNumber(oxygen) &&
      oxygen >=
        TRIAGE_THRESHOLDS.oxygen
          .criticalBelow &&
      oxygen <
        TRIAGE_THRESHOLDS.oxygen
          .urgentBelow,

    buildResult: ({ oxygen }) => ({
      observedValue: oxygen,
      unit: "%",
      operator: "<",

      threshold:
        TRIAGE_THRESHOLDS.oxygen
          .urgentBelow,

      reason:
        `Oxygen saturation is below the configured expected range at ${oxygen}%.`,

      evidence:
        createVitalEvidence({
          label:
            "Oxygen saturation",
          value: oxygen,
          unit: "%",
        }),

      recommendedAction:
        "Repeat the measurement, verify probe placement, assess for breathing difficulty, and request prompt clinician review.",
    }),
  },

  {
    id:
      "URGENT_BREATHING_DIFFICULTY",

    title: "Breathing difficulty",

    priority: PRIORITIES.URGENT,

    clinicalCategory:
      CLINICAL_CATEGORIES.BREATHING,

    legacyCategory: "respiratory",

    check: ({
      breathingDifficulty,
    }) => breathingDifficulty,

    buildResult: ({
      breathingNeedsVerification,
      matchedBreathingSymptoms,
    }) => ({
      observedValue:
        breathingNeedsVerification
          ? "Reported — verification required"
          : "Reported",

      unit: null,
      operator: "present",
      threshold: true,

      reason:
        breathingNeedsVerification
          ? "Breathing difficulty was reported with uncertainty and requires urgent nurse verification."
          : "Breathing difficulty requires urgent clinical assessment.",

      evidence:
        createSymptomEvidence(
          matchedBreathingSymptoms.length >
            0
            ? matchedBreathingSymptoms
            : ["breathing difficulty"]
        ),

      recommendedAction:
        "Confirm the symptom, assess breathing effort, repeat oxygen saturation, and request prompt clinician review.",
    }),
  },

  {
    id:
      "URGENT_HIGH_RESPIRATORY_RATE",

    title:
      "Elevated respiratory rate",

    priority: PRIORITIES.URGENT,

    clinicalCategory:
      CLINICAL_CATEGORIES.BREATHING,

    legacyCategory: "respiratory",

    check: ({ respiratoryRate }) =>
      isRecordedNumber(
        respiratoryRate
      ) &&
      respiratoryRate >
        TRIAGE_THRESHOLDS
          .respiratoryRate
          .urgentAbove &&
      respiratoryRate <=
        TRIAGE_THRESHOLDS
          .respiratoryRate
          .criticalAbove,

    buildResult: ({
      respiratoryRate,
    }) => ({
      observedValue:
        respiratoryRate,

      unit: "/min",
      operator: ">",

      threshold:
        TRIAGE_THRESHOLDS
          .respiratoryRate
          .urgentAbove,

      reason:
        `Respiratory rate is elevated at ${respiratoryRate}/min.`,

      evidence:
        createVitalEvidence({
          label:
            "Respiratory rate",
          value: respiratoryRate,
          unit: "/min",
        }),

      recommendedAction:
        "Repeat the measurement, assess breathing effort, and arrange prompt clinician review.",
    }),
  },

  /*
    ==================================================
    CIRCULATION
    ==================================================
  */

  {
    id:
      "CRITICAL_LOW_SYSTOLIC_BP",

    title:
      "Critically low systolic blood pressure",

    priority: PRIORITIES.CRITICAL,

    clinicalCategory:
      CLINICAL_CATEGORIES.CIRCULATION,

    legacyCategory:
      "blood-pressure",

    check: ({ systolic }) =>
      isRecordedNumber(systolic) &&
      systolic <
        TRIAGE_THRESHOLDS
          .systolicBloodPressure
          .criticalBelow,

    buildResult: ({ systolic }) => ({
      observedValue: systolic,
      unit: " mmHg",
      operator: "<",

      threshold:
        TRIAGE_THRESHOLDS
          .systolicBloodPressure
          .criticalBelow,

      reason:
        `Systolic blood pressure is critically low at ${systolic} mmHg.`,

      evidence:
        createVitalEvidence({
          label:
            "Systolic blood pressure",
          value: systolic,
          unit: " mmHg",
        }),

      recommendedAction:
        "Repeat the blood-pressure measurement, assess circulation and consciousness, and obtain immediate clinician review.",
    }),
  },

  {
    id:
      "CRITICAL_HIGH_HEART_RATE",

    title:
      "Critically elevated heart rate",

    priority: PRIORITIES.CRITICAL,

    clinicalCategory:
      CLINICAL_CATEGORIES.CIRCULATION,

    legacyCategory: "heart-rate",

    check: ({ heartRate }) =>
      isRecordedNumber(heartRate) &&
      heartRate >
        TRIAGE_THRESHOLDS.heartRate
          .criticalAbove,

    buildResult: ({ heartRate }) => ({
      observedValue: heartRate,
      unit: " bpm",
      operator: ">",

      threshold:
        TRIAGE_THRESHOLDS.heartRate
          .criticalAbove,

      reason:
        `Heart rate is critically elevated at ${heartRate} bpm.`,

      evidence:
        createVitalEvidence({
          label: "Heart rate",
          value: heartRate,
          unit: " bpm",
        }),

      recommendedAction:
        "Repeat the pulse measurement, assess circulation and mental status, and obtain immediate clinician review.",
    }),
  },

  {
    id:
      "CRITICAL_LOW_HEART_RATE",

    title:
      "Critically low heart rate",

    priority: PRIORITIES.CRITICAL,

    clinicalCategory:
      CLINICAL_CATEGORIES.CIRCULATION,

    legacyCategory: "heart-rate",

    check: ({ heartRate }) =>
      isRecordedNumber(heartRate) &&
      heartRate <
        TRIAGE_THRESHOLDS.heartRate
          .criticalBelow,

    buildResult: ({ heartRate }) => ({
      observedValue: heartRate,
      unit: " bpm",
      operator: "<",

      threshold:
        TRIAGE_THRESHOLDS.heartRate
          .criticalBelow,

      reason:
        `Heart rate is critically low at ${heartRate} bpm.`,

      evidence:
        createVitalEvidence({
          label: "Heart rate",
          value: heartRate,
          unit: " bpm",
        }),

      recommendedAction:
        "Repeat the pulse measurement, assess consciousness and circulation, and obtain immediate clinician review.",
    }),
  },

  {
    id:
      "URGENT_HIGH_HEART_RATE",

    title: "Elevated heart rate",

    priority: PRIORITIES.URGENT,

    clinicalCategory:
      CLINICAL_CATEGORIES.CIRCULATION,

    legacyCategory: "heart-rate",

    check: ({ heartRate }) =>
      isRecordedNumber(heartRate) &&
      heartRate >
        TRIAGE_THRESHOLDS.heartRate
          .urgentAbove &&
      heartRate <=
        TRIAGE_THRESHOLDS.heartRate
          .criticalAbove,

    buildResult: ({ heartRate }) => ({
      observedValue: heartRate,
      unit: " bpm",
      operator: ">",

      threshold:
        TRIAGE_THRESHOLDS.heartRate
          .urgentAbove,

      reason:
        `Heart rate is elevated at ${heartRate} bpm.`,

      evidence:
        createVitalEvidence({
          label: "Heart rate",
          value: heartRate,
          unit: " bpm",
        }),

      recommendedAction:
        "Repeat the pulse measurement, review associated symptoms, and arrange prompt clinician assessment.",
    }),
  },

  /*
    ==================================================
    EXPOSURE / TEMPERATURE
    ==================================================
  */

  {
    id:
      "CRITICAL_VERY_HIGH_TEMPERATURE",

    title: "Critical hyperthermia",

    priority: PRIORITIES.CRITICAL,

    clinicalCategory:
      CLINICAL_CATEGORIES.EXPOSURE,

    legacyCategory: "temperature",

    check: ({ temperature }) =>
      isRecordedNumber(temperature) &&
      temperature >=
        TRIAGE_THRESHOLDS.temperature
          .criticalAtOrAbove,

    buildResult: ({ temperature }) => ({
      observedValue: temperature,
      unit: "°C",
      operator: ">=",

      threshold:
        TRIAGE_THRESHOLDS.temperature
          .criticalAtOrAbove,

      reason:
        `Temperature is critically elevated at ${temperature}°C.`,

      evidence:
        createVitalEvidence({
          label: "Temperature",
          value: temperature,
          unit: "°C",
        }),

      recommendedAction:
        "Repeat and confirm the temperature measurement, assess mental status and overall condition, and obtain immediate clinician review.",
    }),
  },

  {
    id:
      "CRITICAL_VERY_LOW_TEMPERATURE",

    title: "Critical hypothermia",

    priority: PRIORITIES.CRITICAL,

    clinicalCategory:
      CLINICAL_CATEGORIES.EXPOSURE,

    legacyCategory: "temperature",

    check: ({ temperature }) =>
      isRecordedNumber(temperature) &&
      temperature <
        TRIAGE_THRESHOLDS.temperature
          .criticalBelow,

    buildResult: ({ temperature }) => ({
      observedValue: temperature,
      unit: "°C",
      operator: "<",

      threshold:
        TRIAGE_THRESHOLDS.temperature
          .criticalBelow,

      reason:
        `Temperature is critically low at ${temperature}°C.`,

      evidence:
        createVitalEvidence({
          label: "Temperature",
          value: temperature,
          unit: "°C",
        }),

      recommendedAction:
        "Repeat and confirm the temperature measurement, assess consciousness and circulation, and obtain immediate clinician review.",
    }),
  },

  {
    id:
      "URGENT_HIGH_TEMPERATURE",

    title: "High temperature",

    priority: PRIORITIES.URGENT,

    clinicalCategory:
      CLINICAL_CATEGORIES.EXPOSURE,

    legacyCategory: "temperature",

    check: ({ temperature }) =>
      isRecordedNumber(temperature) &&
      temperature >=
        TRIAGE_THRESHOLDS.temperature
          .urgentAtOrAbove &&
      temperature <
        TRIAGE_THRESHOLDS.temperature
          .criticalAtOrAbove,

    buildResult: ({ temperature }) => ({
      observedValue: temperature,
      unit: "°C",
      operator: ">=",

      threshold:
        TRIAGE_THRESHOLDS.temperature
          .urgentAtOrAbove,

      reason:
        `High temperature was recorded at ${temperature}°C.`,

      evidence:
        createVitalEvidence({
          label: "Temperature",
          value: temperature,
          unit: "°C",
        }),

      recommendedAction:
        "Repeat and confirm the measurement, review associated symptoms, and arrange prompt clinician assessment.",
    }),
  },

  {
    id: "MODERATE_FEVER",

    title: "Elevated temperature",

    priority: PRIORITIES.MODERATE,

    clinicalCategory:
      CLINICAL_CATEGORIES.EXPOSURE,

    legacyCategory: "temperature",

    check: ({ temperature }) =>
      isRecordedNumber(temperature) &&
      temperature >=
        TRIAGE_THRESHOLDS.temperature
          .moderateAtOrAbove &&
      temperature <
        TRIAGE_THRESHOLDS.temperature
          .urgentAtOrAbove,

    buildResult: ({ temperature }) => ({
      observedValue: temperature,
      unit: "°C",
      operator: ">=",

      threshold:
        TRIAGE_THRESHOLDS.temperature
          .moderateAtOrAbove,

      reason:
        `Elevated temperature was recorded at ${temperature}°C.`,

      evidence:
        createVitalEvidence({
          label: "Temperature",
          value: temperature,
          unit: "°C",
        }),

      recommendedAction:
        "Confirm the measurement, review associated symptoms, and continue clinical assessment.",
    }),
  },

  /*
    ==================================================
    GENERAL DANGER SIGNS
    ==================================================
  */

  {
    id:
      "CRITICAL_RED_FLAG_SYMPTOM",

    title:
      "Critical warning symptom",

    priority: PRIORITIES.CRITICAL,

    clinicalCategory:
      CLINICAL_CATEGORIES
        .GENERAL_DANGER_SIGNS,

    legacyCategory: "symptoms",

    check: ({
      matchedCriticalSymptoms,
    }) =>
      matchedCriticalSymptoms.length >
      0,

    buildResult: ({
      matchedCriticalSymptoms,
    }) => ({
      observedValue:
        matchedCriticalSymptoms.join(
          ", "
        ),

      unit: null,
      operator: "contains",

      threshold:
        "configured critical symptom list",

      reason:
        `Critical warning symptom reported: ${matchedCriticalSymptoms.join(
          ", "
        )}.`,

      evidence:
        createSymptomEvidence(
          matchedCriticalSymptoms
        ),

      recommendedAction:
        "Verify the reported symptom immediately and obtain urgent clinician review.",
    }),
  },
];

function calculateRuleConfidence({
  priority,
  triggeredRules,
}) {
  const highestPriorityCount =
    triggeredRules.filter(
      (rule) =>
        rule.priority === priority
    ).length;

  const totalTriggered =
    triggeredRules.length;

  const baseConfidence = {
    [PRIORITIES.CRITICAL]: 94,
    [PRIORITIES.URGENT]: 88,
    [PRIORITIES.MODERATE]: 80,
    [PRIORITIES.LOW]: 75,
  };

  const base =
    baseConfidence[priority] ?? 75;

  const additionalEvidence =
    Math.max(
      0,
      highestPriorityCount - 1
    ) * 2;

  const supportingEvidence =
    Math.max(
      0,
      totalTriggered -
        highestPriorityCount
    );

  return Math.min(
    99,
    base +
      additionalEvidence +
      supportingEvidence
  );
}

function buildCategorySummary(
  triggeredRules
) {
  return triggeredRules.reduce(
    (summary, rule) => {
      const category =
        rule.clinicalCategory;

      if (!summary[category]) {
        summary[category] = {
          category,
          count: 0,
          highestPriority:
            PRIORITIES.LOW,
          ruleIds: [],
        };
      }

      summary[category].count += 1;

      summary[
        category
      ].ruleIds.push(rule.id);

      if (
        PRIORITY_RANK[
          rule.priority
        ] >
        PRIORITY_RANK[
          summary[category]
            .highestPriority
        ]
      ) {
        summary[
          category
        ].highestPriority =
          rule.priority;
      }

      return summary;
    },
    {}
  );
}

export function calculateTriage(
  vitals = {},
  symptoms = []
) {
  const normalizedSymptoms =
    normalizeSymptoms(symptoms);

  const matchedBreathingSymptoms =
    findMatchingSymptoms(
      normalizedSymptoms,
      BREATHING_DIFFICULTY_KEYWORDS
    );

  const context = {
    suddenSevereHeadache: Array.isArray(symptoms) && symptoms.some((symptom) =>
      symptom && typeof symptom === "object" && symptom.present !== false && symptom.confirmed !== false &&
      !["rejected", "removed"].includes(normalizeText(symptom.verificationStatus)) &&
      (normalizeText(symptom.id) === "headache" || normalizeText(symptom.name) === "headache") &&
      normalizeText(symptom.severity) === "severe" && symptom.attributes?.suddenOnset === true),
    oxygen: parseClinicalNumber(
      vitals.oxygen
    ),

    temperature:
      parseClinicalNumber(
        vitals.temperature
      ),

    heartRate:
      parseClinicalNumber(
        vitals.heartRate
      ),

    respiratoryRate:
      parseClinicalNumber(
        vitals.respiratoryRate
      ),

    systolic:
      parseClinicalNumber(
        vitals.systolic
      ),

    diastolic:
      parseClinicalNumber(
        vitals.diastolic
      ),

    breathingDifficulty:
      matchedBreathingSymptoms.length >
      0,

    matchedBreathingSymptoms,

    breathingNeedsVerification:
      symptomRequiresVerification(
        normalizedSymptoms,
        BREATHING_DIFFICULTY_KEYWORDS
      ),

    matchedCriticalSymptoms:
      findMatchingSymptoms(
        normalizedSymptoms,
        CRITICAL_SYMPTOM_KEYWORDS
      ),
  };

  const triggeredRules =
    TRIAGE_RULES.flatMap((rule) => {
      try {
        if (!rule.check(context)) {
          return [];
        }

        const details =
          rule.buildResult(context);

        return [
          {
            id: rule.id,
            title: rule.title,

            /*
              New structured category.
            */
            clinicalCategory:
              rule.clinicalCategory,

            /*
              Kept for compatibility with
              existing frontend code.
            */
            category:
              rule.legacyCategory,

            priority: rule.priority,

            severity: String(
              rule.priority
            ).toLowerCase(),

            guidanceBasis:
              GUIDANCE_BASIS,

            ...details,
          },
        ];
      } catch (error) {
        console.error(
          `Triage rule failed: ${rule.id}`,
          error
        );

        return [];
      }
    });

  if (triggeredRules.length === 0) {
    return {
      priority: PRIORITIES.LOW,

      confidence: 75,

      confidenceType:
        "deterministic-rule-match-strength",

      reasons: [
        "No configured critical, urgent, or moderate safety rule was triggered.",
      ],

      triggeredRules: [],

      highestPriorityRules: [],

      categorySummary: {},

      evaluatedRuleCount:
        TRIAGE_RULES.length,

      engineType:
        "deterministic-safety-engine",

      assessmentFramework:
        "ABCDE-style emergency safety categories",

      disclaimer:
        "This result is generated by configured deterministic safety rules. It is not a diagnosis and does not replace clinical judgement.",
    };
  }

  const highestPriority =
    triggeredRules.reduce(
      (highest, current) =>
        PRIORITY_RANK[
          current.priority
        ] >
        PRIORITY_RANK[highest]
          ? current.priority
          : highest,
      PRIORITIES.LOW
    );

  const highestPriorityRules =
    triggeredRules.filter(
      (rule) =>
        rule.priority ===
        highestPriority
    );

  const confidence =
    calculateRuleConfidence({
      priority: highestPriority,
      triggeredRules,
    });

  return {
    priority: highestPriority,

    confidence,

    confidenceType:
      "deterministic-rule-match-strength",

    reasons:
      highestPriorityRules.map(
        (rule) => rule.reason
      ),

    triggeredRules,

    highestPriorityRules:
      highestPriorityRules.map(
        (rule) => rule.id
      ),

    categorySummary:
      buildCategorySummary(
        triggeredRules
      ),

    evaluatedRuleCount:
      TRIAGE_RULES.length,

    engineType:
      "deterministic-safety-engine",

    assessmentFramework:
      "ABCDE-style emergency safety categories",

    disclaimer:
      "This result is generated by configured deterministic safety rules. It is not a diagnosis and does not replace clinical judgement.",
  };
}

export function evaluateImmediateCriticalSafety({ vitals = {}, symptoms = [] } = {}) {
  const triageResult = calculateTriage(vitals, symptoms);
  const rules = triageResult.triggeredRules.filter(({ priority }) => priority === PRIORITIES.CRITICAL);
  return {
    active: rules.length > 0,
    priority: rules.length > 0 ? PRIORITIES.CRITICAL : null,
    primaryRule: rules[0] || null,
    rules,
    instruction: rules.length > 0
      ? "Immediate assessment by a qualified healthcare professional is required."
      : null,
    diagnosticClaim: false,
  };
}
