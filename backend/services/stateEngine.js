import {
  SYMPTOM_CATALOG,
  isAllowedSymptom,
} from "../config/symptomCatalog.js";

function isObject(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

function cleanString(value) {
  return typeof value === "string"
    ? value.trim()
    : "";
}

function normalizeSymptoms(symptoms = []) {
  if (!Array.isArray(symptoms)) {
    return [];
  }

  return symptoms
    .filter(isObject)
    .map((symptom) => {
      const id = cleanString(symptom.id);

      if (!isAllowedSymptom(id)) {
        return null;
      }

      return {
        id,

        name:
          cleanString(symptom.name) ||
          SYMPTOM_CATALOG[id].displayName,

        present:
          symptom.present !== false,

        duration:
          symptom.duration ?? null,

        severity:
          symptom.severity ?? null,

        confidence:
          Number.isFinite(
            Number(symptom.confidence)
          )
            ? Number(symptom.confidence)
            : null,

        attributes:
          isObject(symptom.attributes)
            ? {
                ...symptom.attributes,
              }
            : {},

        source:
          cleanString(symptom.source) ||
          "patient",
      };
    })
    .filter(Boolean);
}

function normalizeConversation(conversation = []) {
  if (!Array.isArray(conversation)) {
    return [];
  }

  return conversation
    .filter(isObject)
    .map((message) => ({
      role:
        message.role === "assistant"
          ? "assistant"
          : "patient",

      content:
        cleanString(
          message.content ??
            message.message ??
            message.text
        ),

      questionKey:
        cleanString(message.questionKey) ||
        null,

      questionType:
        cleanString(message.questionType) ||
        null,

      timestamp:
        message.timestamp ?? null,
    }))
    .filter((message) => message.content);
}

function normalizeNurseActions(actions = []) {
  if (!Array.isArray(actions)) {
    return [];
  }

  return actions
    .filter(isObject)
    .map((action) => ({
      id:
        cleanString(action.id) ||
        null,

      type:
        cleanString(action.type) ||
        "vital_required",

      field:
        cleanString(action.field) ||
        null,

      label:
        cleanString(action.label) ||
        null,

      message:
        cleanString(action.message) ||
        null,

      status:
        action.status === "completed"
          ? "completed"
          : "pending",

      blocking:
        action.blocking === true,
    }))
    .filter(
      (action) =>
        action.field &&
        action.message
    );
}

export function createInitialAssessment({
  patient = {},
  vitals = {},
  symptoms = [],
  conversation = [],
  nurseActions = [],
  triage = {},
} = {}) {
  return {
    patient:
      isObject(patient)
        ? {
            ...patient,
          }
        : {},

    vitals:
      isObject(vitals)
        ? {
            ...vitals,
          }
        : {},

    symptoms:
      normalizeSymptoms(symptoms),

    deniedSymptoms:
      normalizeSymptoms(symptoms)
        .filter(
          (symptom) =>
            symptom.present === false
        )
        .map(
          (symptom) => symptom.id
        ),

    nurseActions:
      normalizeNurseActions(
        nurseActions
      ),

    conversation:
      normalizeConversation(
        conversation
      ),

    askedQuestions:
      normalizeConversation(conversation)
        .filter(
          (message) =>
            message.role ===
              "assistant" &&
            message.questionKey
        )
        .map(
          (message) =>
            message.questionKey
        ),

    triage:
      isObject(triage)
        ? {
            ...triage,
          }
        : {},

    conversationComplete: false,

    requiresNurseReview: false,

    metadata: {
      createdAt:
        new Date().toISOString(),

      updatedAt:
        new Date().toISOString(),
    },
  };
}

export function normalizeAssessment(
  assessment = {}
) {
  const normalized =
    createInitialAssessment({
      patient:
        assessment.patient,

      vitals:
        assessment.vitals,

      symptoms:
        assessment.symptoms,

      conversation:
        assessment.conversation,

      nurseActions:
        assessment.nurseActions,

      triage:
        assessment.triage,
    });

  return {
    ...normalized,

    deniedSymptoms:
      Array.isArray(
        assessment.deniedSymptoms
      )
        ? [
            ...new Set(
              assessment.deniedSymptoms
                .map(cleanString)
                .filter(isAllowedSymptom)
            ),
          ]
        : normalized.deniedSymptoms,

    askedQuestions:
      Array.isArray(
        assessment.askedQuestions
      )
        ? [
            ...new Set(
              assessment.askedQuestions
                .map(cleanString)
                .filter(Boolean)
            ),
          ]
        : normalized.askedQuestions,

    conversationComplete:
      assessment.conversationComplete ===
      true,

    requiresNurseReview:
      assessment.requiresNurseReview ===
      true,

    metadata: {
      ...normalized.metadata,
      ...(
        isObject(assessment.metadata)
          ? assessment.metadata
          : {}
      ),
      updatedAt:
        new Date().toISOString(),
    },
  };
}

export function addConversationMessage(
  assessment,
  message
) {
  const state =
    normalizeAssessment(assessment);

  const normalizedMessage =
    normalizeConversation([
      message,
    ])[0];

  if (!normalizedMessage) {
    return state;
  }

  const nextConversation = [
    ...state.conversation,
    normalizedMessage,
  ];

  const nextAskedQuestions =
    normalizedMessage.role ===
      "assistant" &&
    normalizedMessage.questionKey
      ? [
          ...new Set([
            ...state.askedQuestions,
            normalizedMessage.questionKey,
          ]),
        ]
      : state.askedQuestions;

  return {
    ...state,

    conversation:
      nextConversation,

    askedQuestions:
      nextAskedQuestions,

    metadata: {
      ...state.metadata,
      updatedAt:
        new Date().toISOString(),
    },
  };
}

export function setSymptoms(
  assessment,
  symptoms
) {
  const state =
    normalizeAssessment(assessment);

  const normalizedSymptoms =
    normalizeSymptoms(symptoms);

  return {
    ...state,

    symptoms:
      normalizedSymptoms,

    deniedSymptoms:
      normalizedSymptoms
        .filter(
          (symptom) =>
            symptom.present === false
        )
        .map(
          (symptom) => symptom.id
        ),

    metadata: {
      ...state.metadata,
      updatedAt:
        new Date().toISOString(),
    },
  };
}

export function setVitals(
  assessment,
  vitals
) {
  const state =
    normalizeAssessment(assessment);

  return {
    ...state,

    vitals:
      isObject(vitals)
        ? {
            ...state.vitals,
            ...vitals,
          }
        : state.vitals,

    metadata: {
      ...state.metadata,
      updatedAt:
        new Date().toISOString(),
    },
  };
}

export function setNurseActions(
  assessment,
  nurseActions
) {
  const state =
    normalizeAssessment(assessment);

  return {
    ...state,

    nurseActions:
      normalizeNurseActions(
        nurseActions
      ),

    metadata: {
      ...state.metadata,
      updatedAt:
        new Date().toISOString(),
    },
  };
}

export function setConversationComplete(
  assessment,
  value
) {
  const state =
    normalizeAssessment(assessment);

  return {
    ...state,

    conversationComplete:
      value === true,

    metadata: {
      ...state.metadata,
      updatedAt:
        new Date().toISOString(),
    },
  };
}

export function setRequiresNurseReview(
  assessment,
  value
) {
  const state =
    normalizeAssessment(assessment);

  return {
    ...state,

    requiresNurseReview:
      value === true,

    metadata: {
      ...state.metadata,
      updatedAt:
        new Date().toISOString(),
    },
  };
}

export function getPresentSymptoms(
  assessment
) {
  const state =
    normalizeAssessment(assessment);

  return state.symptoms.filter(
    (symptom) =>
      symptom.present !== false
  );
}

export function getDeniedSymptoms(
  assessment
) {
  const state =
    normalizeAssessment(assessment);

  return state.symptoms.filter(
    (symptom) =>
      symptom.present === false
  );
}

export function getLastAssistantQuestion(
  assessment
) {
  const state =
    normalizeAssessment(assessment);

  for (
    let index =
      state.conversation.length - 1;
    index >= 0;
    index -= 1
  ) {
    const message =
      state.conversation[index];

    if (
      message.role ===
        "assistant" &&
      message.questionKey
    ) {
      return message;
    }
  }

  return null;
}

export function hasAskedQuestion(
  assessment,
  questionKey
) {
  const state =
    normalizeAssessment(assessment);

  return state.askedQuestions.includes(
    cleanString(questionKey)
  );
}