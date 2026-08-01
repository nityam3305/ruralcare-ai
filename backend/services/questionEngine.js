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
  if (
    value === true ||
    value === false
  ) {
    return true;
  }

  if (typeof value === "number") {
    return Number.isFinite(value);
  }

  if (typeof value === "string") {
    return value.trim().length > 0;
  }

  return (
    value !== null &&
    value !== undefined
  );
}

function normalizeSymptomId(
  symptomId
) {
  return cleanString(symptomId)
    .replace(
      /([a-z0-9])([A-Z])/g,
      "$1_$2"
    )
    .replace(
      /[\s-]+/g,
      "_"
    )
    .toLowerCase();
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

  return (
    symptom.attributes?.[field] ??
    null
  );
}

function isFollowUpAnswered(
  symptom,
  followUp
) {
  const value =
    getSymptomFieldValue(
      symptom,
      followUp.field
    );

  return hasMeaningfulValue(
    value
  );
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
    getCatalogEntry(
      symptom.id
    );

  return {
    questionKey:
      buildSymptomQuestionKey(
        symptom.id,
        followUp.field
      ),

    questionType:
      "symptom",

    symptomId:
      symptom.id,

    symptomName:
      symptom.name ||
      catalogEntry?.displayName ||
      symptom.id,

    field:
      followUp.field,

    required:
      followUp.required !== false,

    message:
      cleanString(
        followUp.question
      ),

    blocking:
      true,
  };
}

function getUnansweredFollowUps(
  symptom
) {
  const followUps =
    getSymptomFollowUps(
      symptom.id
    );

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

/*
 * Every required follow-up must be asked at least once.
 *
 * We intentionally do not use getUnansweredFollowUps() here,
 * because an AI-extracted or inferred value must not silently
 * cause a required deterministic question to be skipped.
 */
function getUnaskedFollowUps({
  assessment,
  symptom,
}) {
  const followUps =
    getSymptomFollowUps(
      symptom.id
    );

  return followUps
    .filter(
      (followUp) =>
        followUp.required !== false
    )
    .filter((followUp) => {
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

/*
 * Repeat a required question only when:
 * 1. it has already been asked, and
 * 2. its field still has no meaningful answer.
 */
function getRepeatedUnansweredFollowUps({
  assessment,
  symptom,
}) {
  const followUps =
    getSymptomFollowUps(
      symptom.id
    );

  return followUps
    .filter(
      (followUp) =>
        followUp.required !== false
    )
    .filter((followUp) => {
      const questionKey =
        buildSymptomQuestionKey(
          symptom.id,
          followUp.field
        );

      return (
        hasAskedQuestion(
          assessment,
          questionKey
        ) &&
        !isFollowUpAnswered(
          symptom,
          followUp
        )
      );
    });
}

function getGeneralQuestion(
  assessment
) {
  for (
    const generalQuestion of
    GENERAL_QUESTIONS
  ) {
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

      questionType:
        "general",

      symptomId:
        null,

      symptomName:
        null,

      field:
        null,

      required:
        false,

      message:
        cleanString(
          generalQuestion.question
        ),

      blocking:
        false,
    };
  }

  return null;
}

function getSymptomPriority(
  symptomId
) {
  const priorities = {
    breathing_difficulty: 1,
    chest_pain: 2,
    dizziness: 3,
    vomiting: 4,
    diarrhea: 5,
    diarrhoea: 5,
    fever: 6,
    weakness: 7,
    abdominal_pain: 8,
    headache: 9,
    cough: 10,
  };

  const normalizedId =
    normalizeSymptomId(
      symptomId
    );

  return (
    priorities[normalizedId] ??
    100
  );
}

function sortSymptomsByPriority(
  symptoms
) {
  return [...symptoms].sort(
    (first, second) => {
      const priorityDifference =
        getSymptomPriority(
          first.id
        ) -
        getSymptomPriority(
          second.id
        );

      if (
        priorityDifference !== 0
      ) {
        return priorityDifference;
      }

      return String(
        first.id || ""
      ).localeCompare(
        String(
          second.id || ""
        )
      );
    }
  );
}

export function getPendingQuestions(
  assessment
) {
  const state =
    normalizeAssessment(
      assessment
    );

  const presentSymptoms =
    sortSymptomsByPriority(
      getPresentSymptoms(
        state
      )
    );

  const questions = [];

  for (
    const symptom of
    presentSymptoms
  ) {
    const followUps =
      getUnansweredFollowUps(
        symptom
      );

    for (
      const followUp of
      followUps
    ) {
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
    normalizeAssessment(
      assessment
    );

  const presentSymptoms =
    sortSymptomsByPriority(
      getPresentSymptoms(
        state
      )
    );

  /*
   * First ask each required symptom follow-up once.
   */
  for (
    const symptom of
    presentSymptoms
  ) {
    const unaskedFollowUps =
      getUnaskedFollowUps({
        assessment:
          state,

        symptom,
      });

    if (
      unaskedFollowUps.length >
      0
    ) {
      return buildSymptomQuestion({
        symptom,

        followUp:
          unaskedFollowUps[0],
      });
    }
  }

  /*
   * Only move to a general question after every required
   * symptom follow-up has already been asked once.
   */
  const generalQuestion =
    getGeneralQuestion(
      state
    );

  if (generalQuestion) {
    return generalQuestion;
  }

  return null;
}

export function getFirstRepeatedQuestion(
  assessment
) {
  const state =
    normalizeAssessment(
      assessment
    );

  const presentSymptoms =
    sortSymptomsByPriority(
      getPresentSymptoms(
        state
      )
    );

  for (
    const symptom of
    presentSymptoms
  ) {
    const repeatedFollowUps =
      getRepeatedUnansweredFollowUps({
        assessment:
          state,

        symptom,
      });

    if (
      repeatedFollowUps.length >
      0
    ) {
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
    normalizeAssessment(
      assessment
    );

  const presentSymptoms =
    sortSymptomsByPriority(
      getPresentSymptoms(
        state
      )
    );

  const missingFields = [];

  for (
    const symptom of
    presentSymptoms
  ) {
    const unansweredFollowUps =
      getUnansweredFollowUps(
        symptom
      );

    for (
      const followUp of
      unansweredFollowUps
    ) {
      missingFields.push({
        symptomId:
          symptom.id,

        symptomName:
          symptom.name ||
          getCatalogEntry(
            symptom.id
          )?.displayName ||
          symptom.id,

        field:
          followUp.field,

        questionKey:
          buildSymptomQuestionKey(
            symptom.id,
            followUp.field
          ),

        question:
          cleanString(
            followUp.question
          ),

        required:
          followUp.required !==
          false,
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
    role:
      "assistant",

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

export function getMissingInformation(
  input = {}
) {
  return getMissingRequiredFields(
    input
  );
}