import {
  GENERAL_QUESTIONS,
  getCatalogEntry,
  getSymptomFollowUps,
} from "../config/symptomCatalog.js";

import {
  getPresentSymptoms,
  hasAskedQuestion,
  normalizeAssessment,
} from "./stateEngine.js";

function cleanString(value) {
  return typeof value === "string"
    ? value.trim()
    : "";
}

function hasMeaningfulValue(value) {
  if (value === true || value === false) {
    return true;
  }

  if (typeof value === "number") {
    return Number.isFinite(value);
  }

  if (typeof value === "string") {
    return value.trim().length > 0;
  }

  return value !== null && value !== undefined;
}

function getSymptomFieldValue(
  symptom,
  field
) {
  if (!symptom || !field) {
    return null;
  }

  if (
    field === "duration" ||
    field === "severity"
  ) {
    return symptom[field] ?? null;
  }

  return symptom.attributes?.[field] ?? null;
}

function isFollowUpAnswered(
  symptom,
  followUp
) {
  const value = getSymptomFieldValue(
    symptom,
    followUp.field
  );

  return hasMeaningfulValue(value);
}

function buildSymptomQuestionKey(
  symptomId,
  field
) {
  return `symptom:${symptomId}:${field}`;
}

function buildSymptomQuestion({
  symptom,
  followUp,
}) {
  const catalogEntry =
    getCatalogEntry(symptom.id);

  return {
    questionKey:
      buildSymptomQuestionKey(
        symptom.id,
        followUp.field
      ),

    questionType: "symptom",

    symptomId: symptom.id,

    symptomName:
      symptom.name ||
      catalogEntry?.displayName ||
      symptom.id,

    field: followUp.field,

    required:
      followUp.required !== false,

    message:
      cleanString(followUp.question),

    blocking: true,
  };
}

function getUnansweredFollowUps(
  symptom
) {
  const followUps =
    getSymptomFollowUps(symptom.id);

  return followUps
    .filter(
      (followUp) =>
        followUp.required !== false
    )
    .filter(
      (followUp) =>
        !isFollowUpAnswered(
          symptom,
          followUp
        )
    );
}

function getUnaskedFollowUps({
  assessment,
  symptom,
}) {
  return getUnansweredFollowUps(
    symptom
  ).filter((followUp) => {
    const questionKey =
      buildSymptomQuestionKey(
        symptom.id,
        followUp.field
      );

    return !hasAskedQuestion(
      assessment,
      questionKey
    );
  });
}

function getRepeatedUnansweredFollowUps({
  assessment,
  symptom,
}) {
  return getUnansweredFollowUps(
    symptom
  ).filter((followUp) => {
    const questionKey =
      buildSymptomQuestionKey(
        symptom.id,
        followUp.field
      );

    return hasAskedQuestion(
      assessment,
      questionKey
    );
  });
}

function getGeneralQuestion(
  assessment
) {
  for (const generalQuestion of GENERAL_QUESTIONS) {
    if (
      !generalQuestion?.key ||
      !generalQuestion?.question
    ) {
      continue;
    }

    if (
      hasAskedQuestion(
        assessment,
        generalQuestion.key
      )
    ) {
      continue;
    }

    return {
      questionKey:
        generalQuestion.key,

      questionType: "general",

      symptomId: null,

      symptomName: null,

      field: null,

      required: false,

      message:
        cleanString(
          generalQuestion.question
        ),

      blocking: false,
    };
  }

  return null;
}

function getSymptomPriority(
  symptomId
) {
  const priorities = {
    breathingDifficulty: 1,
    chestPain: 2,
    dizziness: 3,
    vomiting: 4,
    diarrhea: 5,
    fever: 6,
    weakness: 7,
    abdominalPain: 8,
    headache: 9,
    cough: 10,
  };

  return (
    priorities[symptomId] ??
    100
  );
}

function sortSymptomsByPriority(
  symptoms
) {
  return [...symptoms].sort(
    (first, second) => {
      const priorityDifference =
        getSymptomPriority(first.id) -
        getSymptomPriority(second.id);

      if (priorityDifference !== 0) {
        return priorityDifference;
      }

      return first.id.localeCompare(
        second.id
      );
    }
  );
}

export function getPendingQuestions(
  assessment
) {
  const state =
    normalizeAssessment(assessment);

  const presentSymptoms =
    sortSymptomsByPriority(
      getPresentSymptoms(state)
    );

  const questions = [];

  for (const symptom of presentSymptoms) {
    const followUps =
      getUnansweredFollowUps(symptom);

    for (const followUp of followUps) {
      questions.push(
        buildSymptomQuestion({
          symptom,
          followUp,
        })
      );
    }
  }

  return questions;
}

export function getNextQuestion(
  assessment
) {
  const state =
    normalizeAssessment(assessment);

  const presentSymptoms =
    sortSymptomsByPriority(
      getPresentSymptoms(state)
    );

  for (const symptom of presentSymptoms) {
    const unaskedFollowUps =
      getUnaskedFollowUps({
        assessment: state,
        symptom,
      });

    if (unaskedFollowUps.length > 0) {
      return buildSymptomQuestion({
        symptom,
        followUp:
          unaskedFollowUps[0],
      });
    }
  }

  const generalQuestion =
    getGeneralQuestion(state);

  if (generalQuestion) {
    return generalQuestion;
  }

  return null;
}

export function getFirstRepeatedQuestion(
  assessment
) {
  const state =
    normalizeAssessment(assessment);

  const presentSymptoms =
    sortSymptomsByPriority(
      getPresentSymptoms(state)
    );

  for (const symptom of presentSymptoms) {
    const repeatedFollowUps =
      getRepeatedUnansweredFollowUps({
        assessment: state,
        symptom,
      });

    if (repeatedFollowUps.length > 0) {
      return buildSymptomQuestion({
        symptom,
        followUp:
          repeatedFollowUps[0],
      });
    }
  }

  return null;
}

export function hasPendingRequiredQuestions(
  assessment
) {
  return (
    getPendingQuestions(
      assessment
    ).length > 0
  );
}

export function getMissingRequiredFields(
  assessment
) {
  const state =
    normalizeAssessment(assessment);

  const presentSymptoms =
    sortSymptomsByPriority(
      getPresentSymptoms(state)
    );

  const missingFields = [];

  for (const symptom of presentSymptoms) {
    const unansweredFollowUps =
      getUnansweredFollowUps(symptom);

    for (const followUp of unansweredFollowUps) {
      missingFields.push({
        symptomId: symptom.id,

        symptomName:
          symptom.name ||
          getCatalogEntry(
            symptom.id
          )?.displayName ||
          symptom.id,

        field: followUp.field,

        questionKey:
          buildSymptomQuestionKey(
            symptom.id,
            followUp.field
          ),

        question:
          followUp.question,

        required:
          followUp.required !== false,
      });
    }
  }

  return missingFields;
}

export function formatQuestionForConversation(
  question
) {
  if (!question?.message) {
    return null;
  }

  return {
    role: "assistant",

    content:
      cleanString(
        question.message
      ),

    questionKey:
      question.questionKey ||
      null,

    questionType:
      question.questionType ||
      null,

    timestamp:
      new Date().toISOString(),
  };
  
}
export function getMissingInformation(input = {}) {
  return getMissingRequiredFields(input);
}