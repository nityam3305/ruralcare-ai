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
      "તાવ",
      "તાવ આવે",
      "તાવ છે",
      "તાવું",
      "बुखार",
      "bukhar",
      "bukhaar",
      "tav",
      "taav",
      "feverish",
    ],

    followUps: [
      {
        field: "duration",
        required: true,

        question:
          "How long have you had the fever?",

        translations: {
          Gujarati:
            "તમને તાવ કેટલા સમયથી છે?",
        },
      },

      {
        field: "severity",
        required: true,

        question:
          "How severe does the fever feel: mild, moderate, or severe?",

        translations: {
          Gujarati:
            "તાવ કેટલો ગંભીર લાગે છે: હળવો, મધ્યમ કે ગંભીર?",
        },
      },
    ],

    nurseVitals: [
      "temperature",
    ],
  },

  cough: {
    id: "cough",
    displayName: "Cough",

    aliases: [
      "cough",
      "coughing",
      "dry cough",
      "wet cough",
      "ઉધરસ",
      "ઉધરાસ",
      "ખાંસી",
      "ખાસી",
      "खांसी",
      "khansi",
      "khaansi",
      "udhras",
      "udharas",
    ],

    followUps: [
      {
        field: "duration",
        required: true,

        question:
          "How long have you had the cough?",

        translations: {
          Gujarati:
            "તમને ઉધરસ કેટલા સમયથી છે?",
        },
      },

      {
        field: "type",
        required: true,

        question:
          "Is the cough dry, or are you bringing up mucus?",

        translations: {
          Gujarati:
            "ઉધરસ સુકી છે કે કફ સાથે આવે છે?",
        },
      },

      {
        field: "blood",
        required: true,

        question:
          "Have you noticed any blood while coughing?",

        translations: {
          Gujarati:
            "ઉધરસ વખતે તમને લોહી દેખાયું છે?",
        },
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
      "નબળાઈ",
      "નબળાઇ",
      "અશક્તિ",
      "कमजोरी",
      "kamjori",
      "nabadai",
      "nabḷāī",
    ],

    followUps: [
      {
        field: "duration",
        required: true,

        question:
          "How long have you felt weak?",

        translations: {
          Gujarati:
            "તમને નબળાઈ કેટલા સમયથી લાગે છે?",
        },
      },

      {
        field: "severity",
        required: true,

        question:
          "Is the weakness mild, moderate, or severe?",

        translations: {
          Gujarati:
            "નબળાઈ હળવી, મધ્યમ કે ગંભીર છે?",
        },
      },

      {
        field: "walkingDifficulty",
        required: true,

        question:
          "Are you able to stand and walk normally?",

        translations: {
          Gujarati:
            "શું તમે સામાન્ય રીતે ઊભા રહી અને ચાલી શકો છો?",
        },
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
    displayName:
      "Breathing difficulty",

    aliases: [
      "breathing difficulty",
      "difficulty breathing",
      "shortness of breath",
      "breathless",
      "cannot breathe",
      "can't breathe",
      "trouble breathing",
      "શ્વાસ લેવામાં તકલીફ",
      "શ્વાસ ચડે",
      "શ્વાસની તકલીફ",
      "સાંસ લેવામાં તકલીફ",
      "सांस लेने में तकलीफ",
      "saans lene mein taklif",
      "saans chadhe",
      "breathlessness",
    ],

    followUps: [
      {
        field: "duration",
        required: true,

        question:
          "How long have you had difficulty breathing?",

        translations: {
          Gujarati:
            "તમને શ્વાસ લેવામાં તકલીફ કેટલા સમયથી છે?",
        },
      },

      {
        field: "severity",
        required: true,

        question:
          "Is the breathing difficulty mild, moderate, or severe?",

        translations: {
          Gujarati:
            "શ્વાસ લેવામાં તકલીફ હળવી, મધ્યમ કે ગંભીર છે?",
        },
      },

      {
        field: "atRest",
        required: true,

        question:
          "Does the breathing difficulty happen even while resting?",

        translations: {
          Gujarati:
            "શું આરામ કરતી વખતે પણ શ્વાસ લેવામાં તકલીફ થાય છે?",
        },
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
      "ઉલટી",
      "ઊલટી",
      "ઉલ્ટી",
      "उल्टी",
      "ulti",
    ],

    followUps: [
      {
        field: "duration",
        required: true,

        question:
          "How long have you been vomiting?",

        translations: {
          Gujarati:
            "તમને ઉલ્ટી કેટલા સમયથી થાય છે?",
        },
      },

      {
        field: "frequency",
        required: true,

        question:
          "About how many times have you vomited?",

        translations: {
          Gujarati:
            "તમને અંદાજે કેટલી વાર ઉલ્ટી થઈ છે?",
        },
      },

      {
        field: "blood",
        required: true,

        question:
          "Have you noticed any blood in the vomit?",

        translations: {
          Gujarati:
            "શું ઉલ્ટીમાં લોહી દેખાયું છે?",
        },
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
      "loose motion",
      "ઝાડા",
      "પાતળા ઝાડા",
      "દસ્ત",
      "दस्त",
      "zada",
      "jh ada",
      "jhada",
    ],

    followUps: [
      {
        field: "duration",
        required: true,

        question:
          "How long have you had loose or watery stools?",

        translations: {
          Gujarati:
            "તમને પાતળા અથવા પાણી જેવા ઝાડા કેટલા સમયથી છે?",
        },
      },

      {
        field: "frequency",
        required: true,

        question:
          "About how many times have you passed loose stools?",

        translations: {
          Gujarati:
            "તમને અંદાજે કેટલી વાર પાતળા ઝાડા થયા છે?",
        },
      },

      {
        field: "blood",
        required: true,

        question:
          "Have you noticed blood in the stool?",

        translations: {
          Gujarati:
            "શું ઝાડામાં લોહી દેખાયું છે?",
        },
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
      "છાતીમાં દુખાવો",
      "છાતી દુખે",
      "सीने में दर्द",
      "chhati ma dukhavo",
      "chati dukhay",
    ],

    followUps: [
      {
        field: "duration",
        required: true,

        question:
          "How long have you had the chest pain?",

        translations: {
          Gujarati:
            "તમને છાતીમાં દુખાવો કેટલા સમયથી છે?",
        },
      },

      {
        field: "severity",
        required: true,

        question:
          "Is the chest pain mild, moderate, or severe?",

        translations: {
          Gujarati:
            "છાતીનો દુખાવો હળવો, મધ્યમ કે ગંભીર છે?",
        },
      },

      {
        field: "radiation",
        required: true,

        question:
          "Does the pain spread to your arm, back, neck, or jaw?",

        translations: {
          Gujarati:
            "શું દુખાવો હાથ, પીઠ, ગળા અથવા જડબા સુધી ફેલાય છે?",
        },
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
      "માથાનો દુખાવો",
      "માથું દુખે",
      "માથામાં દુખાવો",
      "सिर दर्द",
      "matha ma dukhavo",
      "mathu dukhay",
    ],

    followUps: [
      {
        field: "duration",
        required: true,

        question:
          "How long have you had the headache?",

        translations: {
          Gujarati:
            "તમને માથાનો દુખાવો કેટલા સમયથી છે?",
        },
      },

      {
        field: "severity",
        required: true,

        question:
          "Is the headache mild, moderate, or severe?",

        translations: {
          Gujarati:
            "માથાનો દુખાવો હળવો, મધ્યમ કે ગંભીર છે?",
        },
      },

      {
        field: "suddenOnset",
        required: true,

        question:
          "Did the headache begin suddenly?",

        translations: {
          Gujarati:
            "શું માથાનો દુખાવો અચાનક શરૂ થયો હતો?",
        },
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
      "ચક્કર",
      "ચકકર",
      "ચક્કર આવે",
      "चक्कर",
      "chakkar",
    ],

    followUps: [
      {
        field: "duration",
        required: true,

        question:
          "How long have you felt dizzy?",

        translations: {
          Gujarati:
            "તમને ચક્કર કેટલા સમયથી આવે છે?",
        },
      },

      {
        field: "fainting",
        required: true,

        question:
          "Have you fainted or nearly fainted?",

        translations: {
          Gujarati:
            "શું તમે બેભાન થયા છો અથવા બેભાન થવા જેવું લાગ્યું છે?",
        },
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
    displayName:
      "Abdominal pain",

    aliases: [
      "abdominal pain",
      "stomach pain",
      "belly pain",
      "pain in stomach",
      "પેટમાં દુખાવો",
      "પેટ દુખે",
      "પેટમાં દુખે",
      "पेट दर्द",
      "pet ma dukhavo",
      "pet dukhay",
    ],

    followUps: [
      {
        field: "duration",
        required: true,

        question:
          "How long have you had the abdominal pain?",

        translations: {
          Gujarati:
            "તમને પેટમાં દુખાવો કેટલા સમયથી છે?",
        },
      },

      {
        field: "severity",
        required: true,

        question:
          "Is the abdominal pain mild, moderate, or severe?",

        translations: {
          Gujarati:
            "પેટનો દુખાવો હળવો, મધ્યમ કે ગંભીર છે?",
        },
      },

      {
        field: "location",
        required: true,

        question:
          "Where exactly is the pain located?",

        translations: {
          Gujarati:
            "દુખાવો ચોક્કસ કયા ભાગમાં થાય છે?",
        },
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
    key:
      "general:additionalSymptoms",

    question:
      "Are you experiencing any other symptoms?",

    translations: {
      Gujarati:
        "શું તમને અન્ય કોઈ લક્ષણો પણ છે?",
    },
  },
];

export function getCatalogEntry(
  symptomId
) {
  return (
    SYMPTOM_CATALOG[
      symptomId
    ] ||
    null
  );
}

export function getAllowedSymptomIds() {
  return Object.keys(
    SYMPTOM_CATALOG
  );
}

export function isAllowedSymptom(
  symptomId
) {
  return Boolean(
    SYMPTOM_CATALOG[
      symptomId
    ]
  );
}

export function getSymptomFollowUps(
  symptomId
) {
  return (
    SYMPTOM_CATALOG[
      symptomId
    ]?.followUps ||
    []
  );
}

export function getRequiredNurseVitals(
  symptomId
) {
  return (
    SYMPTOM_CATALOG[
      symptomId
    ]?.nurseVitals ||
    []
  );
}

export function getLocalizedQuestion(
  question,
  language = "English"
) {
  if (
    !question ||
    typeof question !==
      "object"
  ) {
    return "";
  }

  const selectedLanguage =
    typeof language ===
      "string"
      ? language.trim()
      : "English";

  if (
    selectedLanguage &&
    selectedLanguage !==
      "English"
  ) {
    const translated =
      question.translations?.[
        selectedLanguage
      ];

    if (
      typeof translated ===
        "string" &&
      translated.trim()
    ) {
      return translated.trim();
    }
  }

  return typeof question.question ===
    "string"
    ? question.question.trim()
    : "";
}
