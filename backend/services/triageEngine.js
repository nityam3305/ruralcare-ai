import {
  BREATHING_DIFFICULTY_KEYWORDS,
  CRITICAL_SYMPTOM_KEYWORDS,
  PRIORITIES,
  PRIORITY_RANK,
  TRIAGE_THRESHOLDS,
} from "../config/constants.js";

function normalizeText(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

function normalizeSymptoms(symptoms = []) {
  if (!Array.isArray(symptoms)) {
    return [];
  }

  return symptoms
    .map((symptom) => ({
      name: normalizeText(
        symptom?.name ?? symptom
      ),

      confidence: normalizeText(
        symptom?.confidence
      ),
    }))
    .filter((symptom) => symptom.name);
}

function containsKeyword(
  symptoms,
  keywords
) {
  return symptoms.some((symptom) =>
    keywords.some((keyword) =>
      symptom.name.includes(
        keyword.toLowerCase()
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
          keyword.toLowerCase()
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
    const matchingName = keywords.some(
      (keyword) =>
        symptom.name.includes(
          keyword.toLowerCase()
        )
    );

    const uncertain =
      symptom.confidence.includes("verify") ||
      symptom.confidence.includes(
        "uncertain"
      ) ||
      symptom.confidence.includes(
        "low confidence"
      );

    return matchingName && uncertain;
  });
}

const TRIAGE_RULES = [
  {
    id: "CRITICAL_LOW_OXYGEN",
    title: "Critically low oxygen saturation",
    priority: PRIORITIES.CRITICAL,
    category: "oxygen",

    check: ({ oxygen }) =>
      Number.isFinite(oxygen) &&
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
    }),
  },

  {
    id: "CRITICAL_BREATHING_WITH_LOW_OXYGEN",
    title:
      "Breathing difficulty with reduced oxygen",
    priority: PRIORITIES.CRITICAL,
    category: "respiratory",

    check: ({
      breathingDifficulty,
      oxygen,
    }) =>
      breathingDifficulty &&
      Number.isFinite(oxygen) &&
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
          ? "Breathing difficulty requires nurse verification and was reported alongside reduced oxygen saturation."
          : "Breathing difficulty was reported alongside reduced oxygen saturation.",
    }),
  },

  {
    id: "CRITICAL_VERY_HIGH_TEMPERATURE",
    title: "Critically high temperature",
    priority: PRIORITIES.CRITICAL,
    category: "temperature",

    check: ({ temperature }) =>
      Number.isFinite(temperature) &&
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
    }),
  },

  {
    id: "CRITICAL_VERY_LOW_TEMPERATURE",
    title: "Critically low temperature",
    priority: PRIORITIES.CRITICAL,
    category: "temperature",

    check: ({ temperature }) =>
      Number.isFinite(temperature) &&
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
    }),
  },

  {
    id: "CRITICAL_LOW_SYSTOLIC_BP",
    title:
      "Critically low systolic blood pressure",
    priority: PRIORITIES.CRITICAL,
    category: "blood-pressure",

    check: ({ systolic }) =>
      Number.isFinite(systolic) &&
      systolic <
        TRIAGE_THRESHOLDS
          .systolicBloodPressure
          .criticalBelow,

    buildResult: ({ systolic }) => ({
      observedValue: systolic,
      unit: "mmHg",
      operator: "<",
      threshold:
        TRIAGE_THRESHOLDS
          .systolicBloodPressure
          .criticalBelow,

      reason:
        `Systolic blood pressure is critically low at ${systolic} mmHg.`,
    }),
  },

  {
    id: "CRITICAL_HIGH_HEART_RATE",
    title: "Critically high heart rate",
    priority: PRIORITIES.CRITICAL,
    category: "heart-rate",

    check: ({ heartRate }) =>
      Number.isFinite(heartRate) &&
      heartRate >
        TRIAGE_THRESHOLDS.heartRate
          .criticalAbove,

    buildResult: ({ heartRate }) => ({
      observedValue: heartRate,
      unit: "bpm",
      operator: ">",
      threshold:
        TRIAGE_THRESHOLDS.heartRate
          .criticalAbove,

      reason:
        `Heart rate is critically elevated at ${heartRate} bpm.`,
    }),
  },

  {
    id: "CRITICAL_LOW_HEART_RATE",
    title: "Critically low heart rate",
    priority: PRIORITIES.CRITICAL,
    category: "heart-rate",

    check: ({ heartRate }) =>
      Number.isFinite(heartRate) &&
      heartRate <
        TRIAGE_THRESHOLDS.heartRate
          .criticalBelow,

    buildResult: ({ heartRate }) => ({
      observedValue: heartRate,
      unit: "bpm",
      operator: "<",
      threshold:
        TRIAGE_THRESHOLDS.heartRate
          .criticalBelow,

      reason:
        `Heart rate is critically low at ${heartRate} bpm.`,
    }),
  },

  {
    id: "CRITICAL_HIGH_RESPIRATORY_RATE",
    title:
      "Critically high respiratory rate",
    priority: PRIORITIES.CRITICAL,
    category: "respiratory",

    check: ({ respiratoryRate }) =>
      Number.isFinite(
        respiratoryRate
      ) &&
      respiratoryRate >
        TRIAGE_THRESHOLDS
          .respiratoryRate
          .criticalAbove,

    buildResult: ({
      respiratoryRate,
    }) => ({
      observedValue: respiratoryRate,
      unit: "/min",
      operator: ">",
      threshold:
        TRIAGE_THRESHOLDS
          .respiratoryRate
          .criticalAbove,

      reason:
        `Respiratory rate is critically elevated at ${respiratoryRate}/min.`,
    }),
  },

  {
    id: "CRITICAL_RED_FLAG_SYMPTOM",
    title: "Critical warning symptom",
    priority: PRIORITIES.CRITICAL,
    category: "symptoms",

    check: ({
      matchedCriticalSymptoms,
    }) =>
      matchedCriticalSymptoms.length > 0,

    buildResult: ({
      matchedCriticalSymptoms,
    }) => ({
      observedValue:
        matchedCriticalSymptoms.join(", "),

      unit: null,
      operator: "contains",
      threshold: "critical symptom list",

      reason:
        `Critical warning symptom reported: ${matchedCriticalSymptoms.join(
          ", "
        )}.`,
    }),
  },

  {
    id: "URGENT_LOW_OXYGEN",
    title: "Reduced oxygen saturation",
    priority: PRIORITIES.URGENT,
    category: "oxygen",

    check: ({ oxygen }) =>
      Number.isFinite(oxygen) &&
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
    }),
  },

  {
    id: "URGENT_BREATHING_DIFFICULTY",
    title: "Breathing difficulty",
    priority: PRIORITIES.URGENT,
    category: "respiratory",

    check: ({
      breathingDifficulty,
    }) => breathingDifficulty,

    buildResult: ({
      breathingNeedsVerification,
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
    }),
  },

  {
    id: "URGENT_HIGH_TEMPERATURE",
    title: "High temperature",
    priority: PRIORITIES.URGENT,
    category: "temperature",

    check: ({ temperature }) =>
      Number.isFinite(temperature) &&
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
    }),
  },

  {
    id: "URGENT_HIGH_HEART_RATE",
    title: "Elevated heart rate",
    priority: PRIORITIES.URGENT,
    category: "heart-rate",

    check: ({ heartRate }) =>
      Number.isFinite(heartRate) &&
      heartRate >
        TRIAGE_THRESHOLDS.heartRate
          .urgentAbove &&
      heartRate <=
        TRIAGE_THRESHOLDS.heartRate
          .criticalAbove,

    buildResult: ({ heartRate }) => ({
      observedValue: heartRate,
      unit: "bpm",
      operator: ">",
      threshold:
        TRIAGE_THRESHOLDS.heartRate
          .urgentAbove,

      reason:
        `Heart rate is elevated at ${heartRate} bpm.`,
    }),
  },

  {
    id: "URGENT_HIGH_RESPIRATORY_RATE",
    title:
      "Elevated respiratory rate",
    priority: PRIORITIES.URGENT,
    category: "respiratory",

    check: ({ respiratoryRate }) =>
      Number.isFinite(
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
      observedValue: respiratoryRate,
      unit: "/min",
      operator: ">",
      threshold:
        TRIAGE_THRESHOLDS
          .respiratoryRate
          .urgentAbove,

      reason:
        `Respiratory rate is elevated at ${respiratoryRate}/min.`,
    }),
  },

  {
    id: "MODERATE_FEVER",
    title: "Moderate fever",
    priority: PRIORITIES.MODERATE,
    category: "temperature",

    check: ({ temperature }) =>
      Number.isFinite(temperature) &&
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

export function calculateTriage(
  vitals = {},
  symptoms = []
) {
  const normalizedSymptoms =
    normalizeSymptoms(symptoms);

  const context = {
    oxygen: Number(vitals.oxygen),

    temperature: Number(
      vitals.temperature
    ),

    heartRate: Number(
      vitals.heartRate
    ),

    respiratoryRate: Number(
      vitals.respiratoryRate
    ),

    systolic: Number(vitals.systolic),

    diastolic: Number(
      vitals.diastolic
    ),

    breathingDifficulty:
      containsKeyword(
        normalizedSymptoms,
        BREATHING_DIFFICULTY_KEYWORDS
      ),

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
            category: rule.category,
            priority: rule.priority,
            severity:
              rule.priority.toLowerCase(),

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

      evaluatedRuleCount:
        TRIAGE_RULES.length,

      disclaimer:
        "This confidence value represents deterministic rule-match strength, not diagnostic certainty.",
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

    evaluatedRuleCount:
      TRIAGE_RULES.length,

    disclaimer:
      "This confidence value represents deterministic rule-match strength, not diagnostic certainty.",
  };
}