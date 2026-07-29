import { OLLAMA_CONFIG } from "../config/constants.js";

import {
  buildClinicalPrompt,
} from "./promptBuilder.js";

import {
  validateClinicalResponse,
  buildFallbackSummary,
} from "./responseValidator.js";

/*
  RuralCare AI — Safe Ollama Service

  Ollama is used only for:
  - factual documentation summaries
  - organizing recorded findings
  - suggesting clarification questions

  Ollama does not:
  - calculate triage priority
  - diagnose disease
  - prescribe treatment
*/

function extractJSON(text) {
  if (!text) {
    throw new Error(
      "Ollama returned an empty response."
    );
  }

  const cleaned = String(text)
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const start =
      cleaned.indexOf("{");

    const end =
      cleaned.lastIndexOf("}");

    if (
      start === -1 ||
      end === -1 ||
      end <= start
    ) {
      throw new Error(
        "Ollama response did not contain valid JSON."
      );
    }

    return JSON.parse(
      cleaned.slice(start, end + 1)
    );
  }
}

function cleanString(value) {
  return typeof value === "string"
    ? value.trim()
    : "";
}

function cleanStringArray(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter(
      (item) =>
        typeof item === "string"
    )
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeAIResponse(parsed) {
  /*
    The new prompt requests keyFindings.

    keyConcerns is also accepted temporarily
    for compatibility with older model output.
  */
  const keyFindings =
    cleanStringArray(
      parsed?.keyFindings
    ).length > 0
      ? cleanStringArray(
          parsed.keyFindings
        )
      : cleanStringArray(
          parsed?.keyConcerns
        );

  return {
    summary:
      cleanString(parsed?.summary),

    keyFindings,

    /*
      Keep this alias because the existing frontend
      and clinical route currently use keyConcerns.
    */
    keyConcerns: keyFindings,

    suggestedQuestions:
      cleanStringArray(
        parsed?.suggestedQuestions
      ),
  };
}

async function fetchWithTimeout(
  url,
  options = {},
  timeoutMs =
    OLLAMA_CONFIG.requestTimeoutMs
) {
  const controller =
    new AbortController();

  const timeout = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } catch (error) {
    if (
      error?.name === "AbortError"
    ) {
      throw new Error(
        `Ollama request timed out after ${timeoutMs} ms.`
      );
    }

    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export async function checkOllamaStatus() {
  const response =
    await fetchWithTimeout(
      `${OLLAMA_CONFIG.url}/api/tags`,
      {
        method: "GET",

        headers: {
          Accept:
            "application/json",
        },
      },
      10000
    );

  if (!response.ok) {
    throw new Error(
      `Ollama status request failed with status ${response.status}.`
    );
  }

  const data =
    await response.json();

  const availableModels =
    Array.isArray(data.models)
      ? data.models
          .map(
            (model) => model?.name
          )
          .filter(Boolean)
      : [];

  const modelAvailable =
    availableModels.some(
      (modelName) =>
        modelName ===
          OLLAMA_CONFIG.model ||
        modelName.startsWith(
          `${OLLAMA_CONFIG.model}:`
        )
    );

  return {
    online: true,
    url: OLLAMA_CONFIG.url,

    configuredModel:
      OLLAMA_CONFIG.model,

    modelAvailable,
    availableModels,
  };
}

export async function generateClinicalReasoning(
  assessment
) {
  const {
    patient = {},
    vitals = {},
    symptoms = [],
    triageResult = {},
  } = assessment || {};

  /*
    The replacement promptBuilder expects "triage",
    while the rest of the existing project uses
    "triageResult".
  */
  const prompt =
    buildClinicalPrompt({
      patient,
      vitals,
      symptoms,
      triage: triageResult,
    });

  const response =
    await fetchWithTimeout(
      `${OLLAMA_CONFIG.url}/api/generate`,
      {
        method: "POST",

        headers: {
          "Content-Type":
            "application/json",

          Accept:
            "application/json",
        },

        body: JSON.stringify({
          model:
            OLLAMA_CONFIG.model,

          prompt,

          stream: false,

          format: "json",

          options: {
            temperature: 0,

            top_p: Math.min(
              OLLAMA_CONFIG
                ?.generationOptions
                ?.topP ?? 0.8,
              0.8
            ),

            seed: 42,
          },
        }),
      }
    );

  if (!response.ok) {
    const errorText =
      await response.text();

    throw new Error(
      `Ollama generation failed with status ${response.status}: ${errorText}`
    );
  }

  const data =
    await response.json();

  if (!data?.response) {
    throw new Error(
      "Ollama returned no generated content."
    );
  }

  let parsed;

  try {
    parsed = extractJSON(
      data.response
    );
  } catch (error) {
    console.warn(
      "Ollama JSON parsing failed. Using deterministic fallback:",
      error.message
    );

    return createSafeFallback({
      assessment,
      triageResult,
      reason:
        "invalid-json-response",
      ollamaMetadata: data,
    });
  }

  const normalized =
    normalizeAIResponse(parsed);

  const validation =
    validateClinicalResponse(
      normalized,
      {
        patient,
        vitals,
        symptoms,
        triageResult,
      }
    );

  if (!validation.valid) {
    console.warn(
      "Unsafe Ollama response rejected:",
      validation.errors
    );

    return createSafeFallback({
      assessment,
      triageResult,

      reason:
        "response-validation-failed",

      validationErrors:
        validation.errors,

      ollamaMetadata: data,
    });
  }

  return {
    ...normalized,

    source:
      "validated-local-ai",

    metadata: {
      provider: "ollama",

      model:
        OLLAMA_CONFIG.model,

      validated: true,

      fallbackUsed: false,

      validationErrors: [],

      totalDuration:
        data.total_duration ??
        null,

      loadDuration:
        data.load_duration ??
        null,

      promptEvaluationCount:
        data.prompt_eval_count ??
        null,

      evaluationCount:
        data.eval_count ??
        null,
    },
  };
}

function createSafeFallback({
  assessment,
  triageResult,
  reason,
  validationErrors = [],
  ollamaMetadata = {},
}) {
  const fallback =
    buildFallbackSummary(
      assessment,
      triageResult
    );

  const keyFindings =
    cleanStringArray(
      fallback.keyFindings
    );

  return {
    summary:
      cleanString(
        fallback.summary
      ) ||
      "The recorded patient assessment requires direct nurse review.",

    keyFindings,

    /*
      Compatibility alias for the existing frontend.
    */
    keyConcerns: keyFindings,

    suggestedQuestions:
      cleanStringArray(
        fallback.suggestedQuestions
      ),

    source:
      "deterministic-fallback",

    metadata: {
      provider:
        "deterministic-fallback",

      model:
        OLLAMA_CONFIG.model,

      validated: false,

      fallbackUsed: true,

      fallbackReason: reason,

      validationErrors,

      totalDuration:
        ollamaMetadata
          ?.total_duration ?? null,

      loadDuration:
        ollamaMetadata
          ?.load_duration ?? null,

      promptEvaluationCount:
        ollamaMetadata
          ?.prompt_eval_count ??
        null,

      evaluationCount:
        ollamaMetadata
          ?.eval_count ?? null,
    },
  };
}