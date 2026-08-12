export const APP_CONFIG = {
  name: "Rural Care AI",
  version: "1.0.0",
};

export const SERVER_CONFIG = {
  port: Number(process.env.PORT) || 5000,

  frontendUrl:
    process.env.FRONTEND_URL ||
    "http://localhost:5173",
};

export const SPEECH_TRANSCRIPTION_CONFIG = {
  enabled: readBoolean(process.env.SPEECH_TRANSCRIPTION_ENABLED, false),
  provider: (process.env.SPEECH_TRANSCRIPTION_PROVIDER || "groq").trim().toLowerCase(),
  model: process.env.SPEECH_TRANSCRIPTION_MODEL || "whisper-large-v3-turbo",
  timeoutMs: readBoundedInteger(process.env.SPEECH_TRANSCRIPTION_TIMEOUT_MS, 30000, 60000),
  maxBytes: 8 * 1024 * 1024,
  maxDurationSeconds: 30,
};

export const GOOGLE_TRANSLATION_CONFIG = {
  enabled: readBoolean(process.env.GOOGLE_TRANSLATION_ENABLED, false),
  apiKey: process.env.GOOGLE_TRANSLATE_API_KEY || "",
  timeoutMs: readBoundedInteger(process.env.GOOGLE_TRANSLATION_TIMEOUT_MS, 3000, 4000),
};

function readBoolean(value, fallback = false) {
  if (typeof value !== "string") return fallback;
  return value.trim().toLowerCase() === "true";
}

function readPositiveNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

function readBoundedInteger(value, fallback, maximum) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0
    ? Math.min(number, maximum)
    : fallback;
}

export function isLoopbackOllamaUrl(value) {
  try {
    const url = new URL(value);
    const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    return (url.protocol === "http:" || url.protocol === "https:") &&
      !url.username && !url.password &&
      ["localhost", "127.0.0.1", "::1"].includes(hostname);
  } catch {
    return false;
  }
}

function readRate(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number)
    ? Math.min(1, Math.max(0, number))
    : fallback;
}

export const CONVERSATIONAL_INTERPRETER_CONFIG = {
  enabled: readBoolean(
    process.env.CONVERSATIONAL_INTERPRETER_SHADOW_ENABLED,
    false
  ),
  timeoutMs: readPositiveNumber(
    process.env.CONVERSATIONAL_INTERPRETER_SHADOW_TIMEOUT_MS,
    8000
  ),
  sampleRate: readRate(
    process.env.CONVERSATIONAL_INTERPRETER_SHADOW_SAMPLE_RATE,
    0.01
  ),
  schemaVersion: 2,
};

export function resolveDevelopmentInterpreterEnabled({
  nodeEnv,
  developmentEnabled,
  remoteDemoEnabled,
}) {
  const requested = readBoolean(developmentEnabled, false);
  if (!requested) return false;
  if (nodeEnv !== "production") return true;
  return readBoolean(remoteDemoEnabled, false);
}

export const CONVERSATIONAL_INTERPRETER_DEVELOPMENT_CONFIG = {
  enabled: resolveDevelopmentInterpreterEnabled({
    nodeEnv: process.env.NODE_ENV,
    developmentEnabled:
      process.env.CONVERSATIONAL_INTERPRETER_DEVELOPMENT_ENABLED,
    remoteDemoEnabled:
      process.env.CONVERSATIONAL_INTERPRETER_REMOTE_DEMO_ENABLED,
  }),
  timeoutMs: readPositiveNumber(
    process.env.CONVERSATIONAL_INTERPRETER_DEVELOPMENT_TIMEOUT_MS,
    10000
  ),
  provider: "groq",
  schemaVersion: 3,
};

export const OLLAMA_CONFIG = {
  url:
    process.env.OLLAMA_URL ||
    "http://127.0.0.1:11434",

  model:
    process.env.OLLAMA_MODEL ||
    "llama3.2",

  requestTimeoutMs: 120000,

  generationOptions: {
    temperature: 0.1,
    topP: 0.9,
  },
};

export const CONVERSATIONAL_INTERPRETER_OFFLINE_CONFIG = {
  enabled: readBoolean(process.env.RURALCARE_OFFLINE_MODE_ENABLED, false),
  url: process.env.OLLAMA_URL || "http://127.0.0.1:11434",
  model: process.env.CONVERSATIONAL_INTERPRETER_OLLAMA_MODEL || "gemma3:4b",
  timeoutMs: readBoundedInteger(
    process.env.CONVERSATIONAL_INTERPRETER_OLLAMA_TIMEOUT_MS,
    30000,
    60000
  ),
  numPredict: readBoundedInteger(
    process.env.CONVERSATIONAL_INTERPRETER_OLLAMA_NUM_PREDICT,
    900,
    900
  ),
  numCtx: readBoundedInteger(
    process.env.CONVERSATIONAL_INTERPRETER_OLLAMA_NUM_CTX,
    8192,
    32768
  ),
  temperature: 0,
  keepAlive: `${readBoundedInteger(
    process.env.CONVERSATIONAL_INTERPRETER_OLLAMA_KEEP_ALIVE_MINUTES,
    30,
    60
  )}m`,
};

export const PRIORITIES = {
  LOW: "Low",
  MODERATE: "Moderate",
  URGENT: "Urgent",
  CRITICAL: "Critical",
};

export const PRIORITY_RANK = {
  [PRIORITIES.LOW]: 1,
  [PRIORITIES.MODERATE]: 2,
  [PRIORITIES.URGENT]: 3,
  [PRIORITIES.CRITICAL]: 4,
};

/*
  These are prototype input-validation limits.

  They prevent obviously invalid entries such as:
  - Temperature: 50°C
  - SpO₂: 120%
  - Negative heart rate

  They are not final clinical guidelines.
*/
export const VITAL_INPUT_LIMITS = {
  temperature: {
    min: 30,
    max: 45,
    label: "Temperature",
    unit: "°C",
  },

  heartRate: {
    min: 20,
    max: 250,
    label: "Heart rate",
    unit: "bpm",
  },

  systolic: {
    min: 50,
    max: 250,
    label: "Systolic blood pressure",
    unit: "mmHg",
  },

  diastolic: {
    min: 30,
    max: 150,
    label: "Diastolic blood pressure",
    unit: "mmHg",
  },

  oxygen: {
    min: 50,
    max: 100,
    label: "Oxygen saturation",
    unit: "%",
  },

  respiratoryRate: {
    min: 5,
    max: 80,
    label: "Respiratory rate",
    unit: "/min",
  },
};

/*
  Prototype triage thresholds.

  The rule engine will use these values consistently.
  They should be reviewed by a qualified clinical expert
  before any real-world medical use.
*/
export const TRIAGE_THRESHOLDS = {
  oxygen: {
    criticalBelow: 90,
    urgentBelow: 94,
  },

  temperature: {
    moderateAtOrAbove: 38,
    urgentAtOrAbove: 39,
    criticalAtOrAbove: 40,
    criticalBelow: 35,
  },

  heartRate: {
    criticalBelow: 40,
    urgentAbove: 110,
    criticalAbove: 130,
  },

  respiratoryRate: {
    urgentAbove: 22,
    criticalAbove: 30,
  },

  systolicBloodPressure: {
    criticalBelow: 90,
  },
};

export const CRITICAL_SYMPTOM_KEYWORDS = [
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

export const BREATHING_DIFFICULTY_KEYWORDS = [
  "breathing difficulty",
  "difficulty breathing",
  "shortness of breath",
  "breathlessness",
];

export const SAFETY_NOTICE =
  "This system is a triage-support aid and not a diagnosis. A qualified healthcare professional must review the patient and make the final clinical decision.";
