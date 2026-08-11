import { VITAL_INPUT_LIMITS } from "../config/constants.js";

const VALID_GENDERS = new Set([
  "male",
  "female",
  "other",
  "prefer not to say",
]);

function isEmpty(value) {
  return (
    value === undefined ||
    value === null ||
    String(value).trim() === ""
  );
}

function normalizeString(value) {
  return String(value ?? "").trim();
}

function validateNumber(field, value, errors) {
  const config = VITAL_INPUT_LIMITS[field];

  if (!config) {
    errors.push(`Unknown vital-sign field: ${field}.`);
    return;
  }

  if (isEmpty(value)) {
    errors.push(`${config.label} is required.`);
    return;
  }

  const numericValue = Number(value);

  if (!Number.isFinite(numericValue)) {
    errors.push(`${config.label} must be a valid number.`);
    return;
  }

  if (
    numericValue < config.min ||
    numericValue > config.max
  ) {
    errors.push(
      `${config.label} must be between ${config.min} and ${config.max} ${config.unit}.`
    );
  }
}

function validatePatient(patient, errors) {
  if (
    !patient ||
    typeof patient !== "object" ||
    Array.isArray(patient)
  ) {
    errors.push("Patient information is required.");
    return;
  }

  const patientName = normalizeString(
    patient.patientName
  );

  if (!patientName) {
    errors.push("Patient name is required.");
  } else if (patientName.length > 100) {
    errors.push(
      "Patient name must not exceed 100 characters."
    );
  }

  if (isEmpty(patient.age)) {
    errors.push("Patient age is required.");
  } else {
    const age = Number(patient.age);

    if (!Number.isFinite(age)) {
      errors.push(
        "Patient age must be a valid number."
      );
    } else if (age < 0 || age > 120) {
      errors.push(
        "Patient age must be between 0 and 120 years."
      );
    }
  }

  const gender = normalizeString(
    patient.gender
  );

  if (!gender) {
    errors.push("Patient gender is required.");
  } else if (
    !VALID_GENDERS.has(
      gender.toLowerCase()
    )
  ) {
    errors.push(
      "Patient gender must be Male, Female, Other, or Prefer not to say."
    );
  }

  const language = normalizeString(
    patient.language
  );

  if (!language) {
    errors.push(
      "Patient language is required."
    );
  } else if (language.length > 50) {
    errors.push(
      "Patient language must not exceed 50 characters."
    );
  }

  const notes = normalizeString(
    patient.notes
  );

  if (notes.length > 1000) {
    errors.push(
      "Patient notes must not exceed 1000 characters."
    );
  }

  const patientId = normalizeString(patient.patientId);
  if (patientId && !/^[A-Za-z0-9][A-Za-z0-9_-]{5,63}$/.test(patientId)) {
    errors.push("Patient ID is invalid.");
  }

  const phone = normalizeString(patient.phone);
  if (phone.length > 30 || (phone && !/^[0-9+() .-]{5,30}$/.test(phone))) {
    errors.push("Patient phone is invalid.");
  }
}

function validateVitals(vitals, errors) {
  if (
    !vitals ||
    typeof vitals !== "object" ||
    Array.isArray(vitals)
  ) {
    errors.push("Vital signs are required.");
    return;
  }

  validateNumber(
    "temperature",
    vitals.temperature,
    errors
  );

  validateNumber(
    "heartRate",
    vitals.heartRate,
    errors
  );

  validateNumber(
    "systolic",
    vitals.systolic,
    errors
  );

  validateNumber(
    "diastolic",
    vitals.diastolic,
    errors
  );

  validateNumber(
    "oxygen",
    vitals.oxygen,
    errors
  );

  validateNumber(
    "respiratoryRate",
    vitals.respiratoryRate,
    errors
  );

  const systolic = Number(vitals.systolic);
  const diastolic = Number(vitals.diastolic);

  if (
    Number.isFinite(systolic) &&
    Number.isFinite(diastolic) &&
    systolic <= diastolic
  ) {
    errors.push(
      "Systolic blood pressure must be greater than diastolic blood pressure."
    );
  }
}

function validateRecordedVitals(vitals, errors) {
  if (!vitals || typeof vitals !== "object" || Array.isArray(vitals)) {
    errors.push("Vital signs are required.");
    return;
  }
  for (const field of ["temperature", "heartRate", "systolic", "diastolic", "oxygen", "respiratoryRate"]) {
    if (!isEmpty(vitals[field])) validateNumber(field, vitals[field], errors);
  }
  if (!isEmpty(vitals.systolic) && !isEmpty(vitals.diastolic) && Number(vitals.systolic) <= Number(vitals.diastolic)) {
    errors.push("Systolic blood pressure must be greater than diastolic blood pressure.");
  }

}

function validateSymptoms(symptoms, errors) {
  if (!Array.isArray(symptoms)) {
    errors.push(
      "Symptoms must be provided as an array."
    );
    return;
  }

  if (symptoms.length === 0) {
    errors.push(
      "At least one symptom must be recorded."
    );
    return;
  }

  if (symptoms.length > 50) {
    errors.push(
      "No more than 50 symptoms may be submitted."
    );
    return;
  }

  symptoms.forEach((symptom, index) => {
    if (
      !symptom ||
      typeof symptom !== "object" ||
      Array.isArray(symptom)
    ) {
      errors.push(
        `Symptom ${index + 1} must be an object.`
      );
      return;
    }

    const name = normalizeString(
      symptom.name
    );

    if (!name) {
      errors.push(
        `Symptom ${index + 1} must have a name.`
      );
    } else if (name.length > 150) {
      errors.push(
        `Symptom ${index + 1} name must not exceed 150 characters.`
      );
    }

    const confidence = normalizeString(
      symptom.confidence
    );

    if (confidence.length > 100) {
      errors.push(
        `Symptom ${index + 1} confidence text must not exceed 100 characters.`
      );
    }
  });
}

export function validateAssessment(
  data = {}
) {
  const errors = [];

  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data)
  ) {
    return {
      valid: false,
      errors: [
        "Assessment body must be a JSON object.",
      ],
    };
  }

  validatePatient(
    data.patient,
    errors
  );

  validateVitals(
    data.vitals,
    errors
  );

  validateSymptoms(
    data.symptoms,
    errors
  );

  return {
    valid: errors.length === 0,
    errors,
  };
}

export function validateEmergencyAssessment(data = {}) {
  const errors = [];
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { valid: false, errors: ["Assessment body must be a JSON object."] };
  }
  validatePatient(data.patient, errors);
  validateRecordedVitals(data.vitals, errors);
  if (data.symptoms !== undefined && !Array.isArray(data.symptoms)) {
    errors.push("Symptoms must be provided as an array.");
  } else if (Array.isArray(data.symptoms) && data.symptoms.length > 0) {
    validateSymptoms(data.symptoms, errors);
  }
  return { valid: errors.length === 0, errors };
}
