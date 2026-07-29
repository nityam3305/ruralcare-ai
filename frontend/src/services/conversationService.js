import {
  apiUrl,
} from "../config/api.js";

async function readJsonResponse(
  response
) {
  try {
    return await response.json();
  } catch {
    throw new Error(
      "The backend returned an invalid response."
    );
  }
}

export async function sendConversationTurn({
  patient,
  patientMessage,
  conversation,
  existingSymptoms,
}) {
  const response = await fetch(
    apiUrl("/api/conversation/turn"),
    {
      method: "POST",

      headers: {
        "Content-Type":
          "application/json",
      },

      body: JSON.stringify({
        patient,
        patientMessage,
        conversation,
        existingSymptoms,
      }),
    }
  );

  const data =
    await readJsonResponse(
      response
    );

  if (!response.ok) {
    const validationMessage =
      Array.isArray(
        data.validationErrors
      )
        ? data.validationErrors.join(
            " "
          )
        : "";

    throw new Error(
      validationMessage ||
        data.error ||
        "The conversation request failed."
    );
  }

  return data;
}