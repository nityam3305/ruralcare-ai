export const SYMPTOM_CATALOG = {
  fever: {
    id: "fever",
    displayName: "Fever",

    aliases: [
      "fever",
      "high fever",
      "feeling feverish",
      "body feels hot",
      "hot body",
    ],

    followUps: [
      {
        field: "duration",
        required: true,
        question: "How long have you had the fever?",
      },
      {
        field: "severity",
        required: true,
        question:
          "How severe does the fever feel: mild, moderate, or severe?",
      },
    ],

    nurseVitals: ["temperature"],
  },

  cough: {
    id: "cough",
    displayName: "Cough",

    aliases: [
      "cough",
      "coughing",
      "dry cough",
      "wet cough",
    ],

    followUps: [
      {
        field: "duration",
        required: true,
        question: "How long have you had the cough?",
      },
      {
        field: "type",
        required: true,
        question:
          "Is the cough dry, or are you bringing up mucus?",
      },
      {
        field: "blood",
        required: true,
        question:
          "Have you noticed any blood while coughing?",
      },
    ],

    nurseVitals: [
      "oxygen",
      "respiratoryRate",
    ],
  },

  weakness: {
    id: "weakness",
    displayName: "Weakness",

    aliases: [
      "weakness",
      "weak",
      "very weak",
      "low energy",
      "fatigue",
      "tired",
      "exhausted",
    ],

    followUps: [
      {
        field: "duration",
        required: true,
        question: "How long have you felt weak?",
      },
      {
        field: "severity",
        required: true,
        question:
          "Is the weakness mild, moderate, or severe?",
      },
      {
        field: "walkingDifficulty",
        required: true,
        question:
          "Are you able to stand and walk normally?",
      },
    ],

    nurseVitals: [
      "heartRate",
      "bloodPressure",
      "oxygen",
    ],
  },

  breathingDifficulty: {
    id: "breathingDifficulty",
    displayName: "Breathing difficulty",

    aliases: [
      "breathing difficulty",
      "difficulty breathing",
      "shortness of breath",
      "breathless",
      "cannot breathe",
      "can't breathe",
      "trouble breathing",
    ],

    followUps: [
      {
        field: "duration",
        required: true,
        question:
          "How long have you had difficulty breathing?",
      },
      {
        field: "severity",
        required: true,
        question:
          "Is the breathing difficulty mild, moderate, or severe?",
      },
      {
        field: "atRest",
        required: true,
        question:
          "Does the breathing difficulty happen even while resting?",
      },
    ],

    nurseVitals: [
      "oxygen",
      "respiratoryRate",
      "heartRate",
    ],
  },

  vomiting: {
    id: "vomiting",
    displayName: "Vomiting",

    aliases: [
      "vomiting",
      "vomit",
      "throwing up",
      "threw up",
    ],

    followUps: [
      {
        field: "duration",
        required: true,
        question: "How long have you been vomiting?",
      },
      {
        field: "frequency",
        required: true,
        question:
          "About how many times have you vomited?",
      },
      {
        field: "blood",
        required: true,
        question:
          "Have you noticed any blood in the vomit?",
      },
    ],

    nurseVitals: [
      "heartRate",
      "bloodPressure",
      "temperature",
    ],
  },

  diarrhea: {
    id: "diarrhea",
    displayName: "Diarrhea",

    aliases: [
      "diarrhea",
      "loose motions",
      "loose stools",
      "watery stools",
    ],

    followUps: [
      {
        field: "duration",
        required: true,
        question:
          "How long have you had loose or watery stools?",
      },
      {
        field: "frequency",
        required: true,
        question:
          "About how many times have you passed loose stools?",
      },
      {
        field: "blood",
        required: true,
        question:
          "Have you noticed blood in the stool?",
      },
    ],

    nurseVitals: [
      "heartRate",
      "bloodPressure",
      "temperature",
    ],
  },

  chestPain: {
    id: "chestPain",
    displayName: "Chest pain",

    aliases: [
      "chest pain",
      "pain in chest",
      "chest pressure",
      "chest tightness",
    ],

    followUps: [
      {
        field: "duration",
        required: true,
        question:
          "How long have you had the chest pain?",
      },
      {
        field: "severity",
        required: true,
        question:
          "Is the chest pain mild, moderate, or severe?",
      },
      {
        field: "radiation",
        required: true,
        question:
          "Does the pain spread to your arm, back, neck, or jaw?",
      },
    ],

    nurseVitals: [
      "oxygen",
      "heartRate",
      "bloodPressure",
      "respiratoryRate",
    ],
  },

  headache: {
    id: "headache",
    displayName: "Headache",

    aliases: [
      "headache",
      "head pain",
      "pain in my head",
    ],

    followUps: [
      {
        field: "duration",
        required: true,
        question: "How long have you had the headache?",
      },
      {
        field: "severity",
        required: true,
        question:
          "Is the headache mild, moderate, or severe?",
      },
      {
        field: "suddenOnset",
        required: true,
        question:
          "Did the headache begin suddenly?",
      },
    ],

    nurseVitals: [
      "temperature",
      "bloodPressure",
    ],
  },

  dizziness: {
    id: "dizziness",
    displayName: "Dizziness",

    aliases: [
      "dizziness",
      "dizzy",
      "lightheaded",
      "room spinning",
    ],

    followUps: [
      {
        field: "duration",
        required: true,
        question: "How long have you felt dizzy?",
      },
      {
        field: "fainting",
        required: true,
        question:
          "Have you fainted or nearly fainted?",
      },
    ],

    nurseVitals: [
      "heartRate",
      "bloodPressure",
      "oxygen",
    ],
  },

  abdominalPain: {
    id: "abdominalPain",
    displayName: "Abdominal pain",

    aliases: [
      "abdominal pain",
      "stomach pain",
      "belly pain",
      "pain in stomach",
    ],

    followUps: [
      {
        field: "duration",
        required: true,
        question:
          "How long have you had the abdominal pain?",
      },
      {
        field: "severity",
        required: true,
        question:
          "Is the abdominal pain mild, moderate, or severe?",
      },
      {
        field: "location",
        required: true,
        question:
          "Where exactly is the pain located?",
      },
    ],

    nurseVitals: [
      "temperature",
      "heartRate",
      "bloodPressure",
    ],
  },
};

export const GENERAL_QUESTIONS = [
  {
    key: "general:additionalSymptoms",
    question:
      "Are you experiencing any other symptoms?",
  },
];

export function getCatalogEntry(symptomId) {
  return SYMPTOM_CATALOG[symptomId] || null;
}

export function getAllowedSymptomIds() {
  return Object.keys(SYMPTOM_CATALOG);
}

export function isAllowedSymptom(symptomId) {
  return Boolean(SYMPTOM_CATALOG[symptomId]);
}

export function getSymptomFollowUps(symptomId) {
  return SYMPTOM_CATALOG[symptomId]?.followUps || [];
}

export function getRequiredNurseVitals(symptomId) {
  return SYMPTOM_CATALOG[symptomId]?.nurseVitals || [];
}