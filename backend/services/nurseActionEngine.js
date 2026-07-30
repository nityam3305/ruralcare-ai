import {
  getRequiredNurseVitals,
} from "../config/symptomCatalog.js";

import {
  getPresentSymptoms,
  normalizeAssessment,
} from "./stateEngine.js";

const VITAL_LABELS = {
  temperature: "Temperature",
  oxygen: "Oxygen Saturation (SpO₂)",
  heartRate: "Heart Rate",
  bloodPressure: "Blood Pressure",
  respiratoryRate: "Respiratory Rate",
};

function hasValue(value) {
  return (
    value !== null &&
    value !== undefined &&
    value !== ""
  );
}

function createAction(field) {
  return {
    id: `vital:${field}`,
    type: "vital_required",
    field,
    label: VITAL_LABELS[field] || field,
    message: `Please measure and enter the patient's ${
      VITAL_LABELS[field] || field
    }.`,
    status: "pending",
    blocking: false,
  };
}

export function generateNurseActions(
  assessment
) {
  const state =
    normalizeAssessment(assessment);

  const requiredVitals = new Set();

  const symptoms =
    getPresentSymptoms(state);

  for (const symptom of symptoms) {
    const vitals =
      getRequiredNurseVitals(
        symptom.id
      );

    vitals.forEach((vital) =>
      requiredVitals.add(vital)
    );
  }

  const actions = [];

  for (const field of requiredVitals) {
    if (
      hasValue(state.vitals?.[field])
    ) {
      continue;
    }

    actions.push(
      createAction(field)
    );
  }

  return actions;
}

export function applyNurseActions(
  assessment
) {
  const state =
    normalizeAssessment(assessment);

  const actions =
    generateNurseActions(state);

  return {
    ...state,

    nurseActions: actions,

    requiresNurseReview:
      actions.length > 0,

    metadata: {
      ...state.metadata,
      updatedAt:
        new Date().toISOString(),
    },
  };
}

export function completeNurseAction(
  assessment,
  field
) {
  const state =
    normalizeAssessment(assessment);

  const nurseActions =
    state.nurseActions.map(
      (action) => {
        if (
          action.field !== field
        ) {
          return action;
        }

        return {
          ...action,
          status: "completed",
        };
      }
    );

  const pending =
    nurseActions.some(
      (action) =>
        action.status ===
        "pending"
    );

  return {
    ...state,

    nurseActions,

    requiresNurseReview:
      pending,

    metadata: {
      ...state.metadata,
      updatedAt:
        new Date().toISOString(),
    },
  };
}

export function getPendingNurseActions(
  assessment
) {
  const state =
    normalizeAssessment(assessment);

  return state.nurseActions.filter(
    (action) =>
      action.status ===
      "pending"
  );
}