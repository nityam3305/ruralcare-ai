const VITAL_LIMITS = {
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

function isMissing(value) {
  return (
    value === undefined ||
    value === null ||
    String(value).trim() === ""
  );
}

export function validateAssessment(body = {}) {
  const errors = [];

  if (!body.patient) {
    errors.push("Patient information is required.");
  }

  if (!body.vitals) {
    errors.push("Patient vital signs are required.");

    return {
      valid: false,
      errors,
    };
  }

  for (const [field, limits] of Object.entries(
    VITAL_LIMITS
  )) {
    const rawValue = body.vitals[field];

    if (isMissing(rawValue)) {
      errors.push(`${limits.label} is required.`);
      continue;
    }

    const numericValue = Number(rawValue);

    if (!Number.isFinite(numericValue)) {
      errors.push(
        `${limits.label} must be a valid number.`
      );
      continue;
    }

    if (
      numericValue < limits.min ||
      numericValue > limits.max
    ) {
      errors.push(
        `${limits.label} must be between ${limits.min} and ${limits.max} ${limits.unit}.`
      );
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}