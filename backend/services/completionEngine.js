import {
  getMissingRequiredFields,
  hasPendingRequiredQuestions,
} from "./questionEngine.js";

import {
  getPresentSymptoms,
  normalizeAssessment,
} from "./stateEngine.js";
import { normalizeClinicalText } from "../utils/textNormalizer.js";

function cleanString(value) {
  return typeof value === "string"
    ? value.trim()
    : "";
}

function isMeaningfulAnswer(value) {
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
    const normalized =
      value.trim().toLowerCase();

    if (!normalized) {
      return false;
    }

    const emptyValues = new Set([
      "unknown",
      "not known",
      "not provided",
      "not mentioned",
      "unspecified",
      "none",
      "null",
      "n/a",
      "na",
    ]);

    return !emptyValues.has(
      normalized
    );
  }

  return (
    value !== null &&
    value !== undefined
  );
}

function hasGeneralQuestionBeenAsked(
  assessment
) {
  return assessment.askedQuestions.includes(
    "general:additionalSymptoms"
  );
}

function getLastPatientMessage(
  assessment
) {
  for (
    let index =
      assessment.conversation.length -
      1;
    index >= 0;
    index -= 1
  ) {
    const message =
      assessment.conversation[
        index
      ];

    if (
      message.role === "patient"
    ) {
      return cleanString(
        message.content
      );
    }
  }

  return "";
}

function normalizePatientReply(
  value
) {
  return normalizeClinicalText(value)
    .replace(/\|/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function patientDeniedAdditionalSymptoms(
  assessment
) {
  if (assessment.additionalSymptomsAnswer === false) {
    return true;
  }

  const lastPatientMessage =
    normalizePatientReply(
      getLastPatientMessage(
        assessment
      )
    );

  if (!lastPatientMessage) {
    return false;
  }

  const denialPatterns = [
    /^no$/,
    /^nope$/,
    /^none$/,
    /^nothing$/,
    /^nothing else$/,
    /^no other symptoms$/,
    /^no additional symptoms$/,
    /^that's all$/,
    /^that is all$/,
    /^only that$/,
    /^just that$/,
    /^i have no other symptoms$/,
    /^i don't have any other symptoms$/,
    /^i do not have any other symptoms$/,
    /^not$/,
    /^બીજું કાંઈ not$/,
    /^બીજું કંઈ not$/,
    /^બીજી કોઈ તકલીફ not$/,

    /^ના$/,
    /^નહીં$/,
    /^નહિ$/,
    /^બીજું કંઈ નથી$/,
    /^બીજુ કંઈ નથી$/,
    /^બીજા કોઈ લક્ષણો નથી$/,
    /^માત્ર એટલું જ$/,
    /^બસ એટલું જ$/,

    /^नहीं$/,
    /^नही$/,
    /^और कोई लक्षण नहीं$/,
    /^कोई और लक्षण नहीं$/,
    /^बस इतना ही$/,

    /^नाही$/,
    /^इतर कोणतीही लक्षणे नाहीत$/,
    /^बस एवढेच$/,

    /^না$/,
    /^আর কোনো উপসর্গ নেই$/,
    /^এটুকুই$/,

    /^இல்லை$/,
    /^வேறு அறிகுறிகள் இல்லை$/,

    /^లేదు$/,
    /^ఇతర లక్షణాలు లేవు$/,

    /^ಇಲ್ಲ$/,
    /^ಬೇರೆ ಯಾವುದೇ ಲಕ್ಷಣಗಳಿಲ್ಲ$/,
  ];

  return denialPatterns.some(
    (pattern) =>
      pattern.test(
        lastPatientMessage
      )
  );
}

function getAnsweredRequiredFieldCount(
  assessment
) {
  const symptoms =
    getPresentSymptoms(
      assessment
    );

  let count = 0;

  for (
    const symptom of symptoms
  ) {
    if (
      isMeaningfulAnswer(
        symptom.duration
      )
    ) {
      count += 1;
    }

    if (
      isMeaningfulAnswer(
        symptom.severity
      )
    ) {
      count += 1;
    }

    for (
      const value of Object.values(
        symptom.attributes || {}
      )
    ) {
      if (
        isMeaningfulAnswer(
          value
        )
      ) {
        count += 1;
      }
    }
  }

  return count;
}

export function evaluateConversationCompletion(
  assessment
) {
  const additionalSymptomsAnswer =
    assessment?.additionalSymptomsAnswer;
  const state =
    normalizeAssessment(
      assessment
    );
  state.additionalSymptomsAnswer =
    additionalSymptomsAnswer;

  const presentSymptoms =
    getPresentSymptoms(
      state
    );

  const missingRequiredFields =
    getMissingRequiredFields(
      state
    );

  const hasSymptoms =
    presentSymptoms.length > 0;

  const requiredQuestionsComplete =
    !hasPendingRequiredQuestions(
      state
    );

  const generalQuestionAsked =
    hasGeneralQuestionBeenAsked(
      state
    );

  const additionalSymptomsResolved =
    generalQuestionAsked &&
    patientDeniedAdditionalSymptoms(
      state
    );

  const complete =
    hasSymptoms &&
    requiredQuestionsComplete &&
    additionalSymptomsResolved;

  return {
    complete,

    conversationComplete:
      complete,

    hasSymptoms,

    requiredQuestionsComplete,

    generalQuestionAsked,

    additionalSymptomsResolved,

    missingRequiredFields,

    answeredRequiredFieldCount:
      getAnsweredRequiredFieldCount(
        state
      ),

    reason:
      complete
        ? "All required symptom follow-up questions are answered and the patient reported no additional symptoms."
        : getIncompleteReason({
            hasSymptoms,

            requiredQuestionsComplete,

            generalQuestionAsked,

            additionalSymptomsResolved,

            missingRequiredFields,
          }),
  };
}

function getIncompleteReason({
  hasSymptoms,
  requiredQuestionsComplete,
  generalQuestionAsked,
  additionalSymptomsResolved,
  missingRequiredFields,
}) {
  if (!hasSymptoms) {
    return "No supported symptom has been identified yet.";
  }

  if (
    !requiredQuestionsComplete
  ) {
    const firstMissing =
      missingRequiredFields[0];

    if (firstMissing) {
      return `The ${firstMissing.field} field for ${firstMissing.symptomName} is still missing.`;
    }

    return "One or more required symptom follow-up questions are still unanswered.";
  }

  if (!generalQuestionAsked) {
    return "The patient has not yet been asked whether there are any additional symptoms.";
  }

  if (
    !additionalSymptomsResolved
  ) {
    return "The patient's response about additional symptoms has not been resolved.";
  }

  return "The conversation is not complete yet.";
}

export function markConversationCompletion(
  assessment
) {
  const state =
    normalizeAssessment(
      assessment
    );

  const result =
    evaluateConversationCompletion(
      state
    );

  return {
    ...state,

    conversationComplete:
      result.complete,

    completion:
      result,

    metadata: {
      ...state.metadata,

      updatedAt:
        new Date()
          .toISOString(),
    },
  };
}

export function shouldContinueConversation(
  assessment
) {
  return !evaluateConversationCompletion(
    assessment
  ).complete;
}

export function getCompletionMessage(
  assessment
) {
  const completion =
    evaluateConversationCompletion(
      assessment
    );

  if (!completion.complete) {
    return null;
  }

  return {
    role:
      "assistant",

    content:
      "Thank you. I have enough information for the nurse to review your symptoms.",

    questionKey:
      null,

    questionType:
      "completion",

    timestamp:
      new Date()
        .toISOString(),
  };
}
