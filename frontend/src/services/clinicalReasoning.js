import { apiUrl } from "../config/api.js";

export async function generateClinicalReasoning({
  patient = {},
  symptoms = [],
  vitals = {},
  triageResult = {},
}) {
  try {
    const response = await fetch(
      apiUrl("/api/clinical-reasoning"),
      {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
        },

        body: JSON.stringify({
          patient,
          symptoms,
          vitals,
          triageResult,
        }),
      }
    );

    if (!response.ok) {
      throw new Error(
        `Backend request failed: ${response.status}`
      );
    }

    const data = await response.json();

    if (!data.success) {
      throw new Error(
        data.message ||
          "Clinical reasoning request failed."
      );
    }

    return {
      priority: data.priority,

      summary:
        data.reasoning?.summary ||
        "No clinical summary available.",

      keyConcerns:
        data.reasoning?.keyConcerns || [],

      suggestedQuestions:
        data.reasoning?.suggestedQuestions || [],

      disclaimer:
        "This clinical reasoning support is not a diagnosis and must not replace assessment or decision-making by a qualified healthcare professional.",
    };
  } catch (error) {
    console.error(
      "Clinical reasoning service error:",
      error
    );

    // -----------------------------------------
    // FALLBACK
    // -----------------------------------------
    // If the backend is unavailable, return a
    // safe fallback instead of crashing the page.
    // -----------------------------------------

    return {
      priority:
        triageResult.priority || "Unknown",

      summary:
        "Clinical reasoning service is currently unavailable. Please review the patient's symptoms and vital signs directly.",

      keyConcerns:
        triageResult.reasons || [
          "Review patient symptoms and vital signs.",
        ],

      suggestedQuestions: [
        "Confirm the onset and progression of the reported symptoms.",
        "Review the patient's current vital signs and clinical condition.",
      ],

      disclaimer:
        "This clinical reasoning support is not a diagnosis and must not replace assessment or decision-making by a qualified healthcare professional.",
    };
  }
}
