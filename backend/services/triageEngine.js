const PRIORITY_RANK = {
  Low: 1,
  Moderate: 2,
  Urgent: 3,
  Critical: 4,
};

function normalizeSymptoms(symptoms = []) {
  return symptoms.map((symptom) =>
    String(symptom?.name || symptom || "")
      .trim()
      .toLowerCase()
  );
}

function includesAnyKeyword(values, keywords) {
  return values.some((value) =>
    keywords.some((keyword) => value.includes(keyword))
  );
}

const triageRules = [
  {
    id: "CRITICAL_OXYGEN",
    priority: "Critical",
    condition: ({ oxygen }) =>
      Number.isFinite(oxygen) && oxygen < 90,
    reason: ({ oxygen }) =>
      `Oxygen saturation is critically low at ${oxygen}%.`,
  },

  {
    id: "CRITICAL_BREATHING_LOW_OXYGEN",
    priority: "Critical",
    condition: ({ oxygen, hasBreathingDifficulty }) =>
      hasBreathingDifficulty &&
      Number.isFinite(oxygen) &&
      oxygen < 94,
    reason: () =>
      "Breathing difficulty was reported alongside reduced oxygen saturation.",
  },

  {
    id: "CRITICAL_LOW_SYSTOLIC_BP",
    priority: "Critical",
    condition: ({ systolic }) =>
      Number.isFinite(systolic) && systolic < 90,
    reason: ({ systolic }) =>
      `Systolic blood pressure is critically low at ${systolic} mmHg.`,
  },

  {
    id: "CRITICAL_HIGH_RESPIRATORY_RATE",
    priority: "Critical",
    condition: ({ respiratoryRate }) =>
      Number.isFinite(respiratoryRate) &&
      respiratoryRate > 30,
    reason: ({ respiratoryRate }) =>
      `Respiratory rate is critically elevated at ${respiratoryRate}/min.`,
  },

  {
    id: "CRITICAL_HIGH_HEART_RATE",
    priority: "Critical",
    condition: ({ heartRate }) =>
      Number.isFinite(heartRate) && heartRate > 130,
    reason: ({ heartRate }) =>
      `Heart rate is critically elevated at ${heartRate} bpm.`,
  },

  {
    id: "CRITICAL_LOW_HEART_RATE",
    priority: "Critical",
    condition: ({ heartRate }) =>
      Number.isFinite(heartRate) && heartRate < 40,
    reason: ({ heartRate }) =>
      `Heart rate is critically low at ${heartRate} bpm.`,
  },

  {
    id: "CRITICAL_RED_FLAG_SYMPTOM",
    priority: "Critical",
    condition: ({ matchedCriticalSymptoms }) =>
      matchedCriticalSymptoms.length > 0,
    reason: ({ matchedCriticalSymptoms }) =>
      `Critical warning symptom reported: ${matchedCriticalSymptoms.join(
        ", "
      )}.`,
  },

  {
    id: "URGENT_OXYGEN",
    priority: "Urgent",
    condition: ({ oxygen }) =>
      Number.isFinite(oxygen) &&
      oxygen >= 90 &&
      oxygen < 94,
    reason: ({ oxygen }) =>
      `Oxygen saturation is below the expected range at ${oxygen}%.`,
  },

  {
    id: "URGENT_BREATHING_DIFFICULTY",
    priority: "Urgent",
    condition: ({ hasBreathingDifficulty }) =>
      hasBreathingDifficulty,
    reason: () =>
      "Breathing difficulty was reported and requires clinical verification.",
  },

  {
    id: "URGENT_HIGH_TEMPERATURE",
    priority: "Urgent",
    condition: ({ temperature }) =>
      Number.isFinite(temperature) && temperature >= 39,
    reason: ({ temperature }) =>
      `High temperature was recorded at ${temperature}°C.`,
  },

  {
    id: "URGENT_RESPIRATORY_RATE",
    priority: "Urgent",
    condition: ({ respiratoryRate }) =>
      Number.isFinite(respiratoryRate) &&
      respiratoryRate > 22 &&
      respiratoryRate <= 30,
    reason: ({ respiratoryRate }) =>
      `Respiratory rate is elevated at ${respiratoryRate}/min.`,
  },

  {
    id: "URGENT_HEART_RATE",
    priority: "Urgent",
    condition: ({ heartRate }) =>
      Number.isFinite(heartRate) &&
      heartRate > 110 &&
      heartRate <= 130,
    reason: ({ heartRate }) =>
      `Heart rate is elevated at ${heartRate} bpm.`,
  },

  {
    id: "MODERATE_FEVER",
    priority: "Moderate",
    condition: ({ temperature }) =>
      Number.isFinite(temperature) &&
      temperature >= 38 &&
      temperature < 39,
    reason: ({ temperature }) =>
      `Elevated temperature was recorded at ${temperature}°C.`,
  },
];

export function calculateTriage(vitals = {}, symptoms = []) {
  const symptomNames = normalizeSymptoms(symptoms);

  const criticalKeywords = [
    "chest pain",
    "loss of consciousness",
    "unconscious",
    "seizure",
    "severe bleeding",
    "confusion",
    "stroke",
    "blue lips",
    "cyanosis",
  ];

  const breathingKeywords = [
    "breathing difficulty",
    "difficulty breathing",
    "shortness of breath",
    "breathlessness",
  ];

  const matchedCriticalSymptoms = symptomNames.filter((symptom) =>
    criticalKeywords.some((keyword) =>
      symptom.includes(keyword)
    )
  );

  const context = {
    oxygen: Number(vitals.oxygen),
    heartRate: Number(vitals.heartRate),
    respiratoryRate: Number(vitals.respiratoryRate),
    temperature: Number(vitals.temperature),
    systolic: Number(vitals.systolic),
    diastolic: Number(vitals.diastolic),

    hasBreathingDifficulty: includesAnyKeyword(
      symptomNames,
      breathingKeywords
    ),

    matchedCriticalSymptoms,
  };

  const matchedRules = triageRules
    .filter((rule) => {
      try {
        return rule.condition(context);
      } catch {
        return false;
      }
    })
    .map((rule) => ({
      id: rule.id,
      priority: rule.priority,
      reason: rule.reason(context),
    }));

  if (matchedRules.length === 0) {
    return {
      priority: "Low",
      reasons: [
        "No configured critical, urgent, or moderate rule was triggered.",
      ],
      triggeredRules: [],
    };
  }

  const highestPriority = matchedRules.reduce(
    (highest, rule) =>
      PRIORITY_RANK[rule.priority] >
      PRIORITY_RANK[highest]
        ? rule.priority
        : highest,
    "Low"
  );

  const highestPriorityRules = matchedRules.filter(
    (rule) =>
      PRIORITY_RANK[rule.priority] ===
      PRIORITY_RANK[highestPriority]
  );

  return {
    priority: highestPriority,
    reasons: highestPriorityRules.map(
      (rule) => rule.reason
    ),
    triggeredRules: matchedRules.map((rule) => rule.id),
  };
}