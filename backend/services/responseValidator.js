function isNonEmptyString(value) {
  return (
    typeof value === "string" &&
    value.trim().length > 0
  );
}

function isStringArray(value) {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        typeof item === "string" &&
        item.trim().length > 0
    )
  );
}

export function validateClinicalReasoningResponse(
  response
) {
  const errors = [];

  if (
    !response ||
    typeof response !== "object" ||
    Array.isArray(response)
  ) {
    return {
      valid: false,
      errors: [
        "Clinical reasoning response must be an object.",
      ],
    };
  }

  if (!isNonEmptyString(response.summary)) {
    errors.push(
      "Clinical reasoning summary must be a non-empty string."
    );
  }

  if (!isStringArray(response.keyConcerns)) {
    errors.push(
      "Clinical reasoning keyConcerns must be an array of non-empty strings."
    );
  }

  if (
    !isStringArray(
      response.suggestedQuestions
    )
  ) {
    errors.push(
      "Clinical reasoning suggestedQuestions must be an array of non-empty strings."
    );
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}