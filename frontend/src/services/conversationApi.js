const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5000";

function createApiError(message, status, data) {
  const error = new Error(message);
  error.status = status;
  error.data = data;
  return error;
}

/**
 * Sends one patient message to the adaptive symptom conversation backend.
 */
export async function sendConversationTurn({
  patient,
  vitals,
  patientMessage,
  conversation = [],
  existingSymptoms = [],
  language = "English",
}) {
  const controller = new AbortController();

  const timeoutId = setTimeout(() => {
    controller.abort();
  }, 130000);

  try {
    const response = await fetch(
      `${API_BASE_URL}/api/conversation/turn`,
      {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
        },

        body: JSON.stringify({
          patient,
          vitals,
          patientMessage,
          conversation,
          existingSymptoms,
          language,
        }),

        signal: controller.signal,
      }
    );

    let data;

    try {
      data = await response.json();
    } catch {
      throw createApiError(
        "The backend returned an invalid response.",
        response.status,
        null
      );
    }

    if (!response.ok) {
      throw createApiError(
        data?.message ||
          data?.error ||
          "The conversation request failed.",
        response.status,
        data
      );
    }

    return data;
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error(
        "The local AI took too long to respond. Please try again."
      );
    }

    if (error instanceof TypeError) {
      throw new Error(
        "Unable to connect to the Rural Care AI backend. Make sure the backend is running on port 5000."
      );
    }

    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}