import { OLLAMA_CONFIG } from "../config/constants.js";

import {
  buildClinicalPrompt,
} from "./promptBuilder.js";

import {
  validateClinicalResponse,
  buildFallbackSummary,
} from "./responseValidator.js";

import {
  generateJsonWithProviders,
} from "./aiProvider.js";
import { buildClinicalReasoningContext } from "./clinicalHistoryContext.js";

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
    ? value.trim().slice(0, 1200)
    : "";
}

function cleanStringArray(value, limit = 8) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter(
      (item) =>
        typeof item === "string"
    )
    .map((item) => item.trim().slice(0, 500))
    .filter(Boolean)
    .slice(0, limit);
}

export function normalizeAIResponse(parsed) {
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

    historicalContext: cleanStringArray(parsed?.historicalContext),
    relevantChangesFromPriorAssessments: cleanStringArray(parsed?.relevantChangesFromPriorAssessments),
    clinicianAttentionPoints: cleanStringArray(parsed?.clinicianAttentionPoints),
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
  const { patient = {}, vitals = {}, symptoms = [], triageResult = {} } = assessment || {};
  const reasoningContext = buildClinicalReasoningContext(assessment);

  /*
    The replacement promptBuilder expects "triage",
    while the rest of the existing project uses
    "triageResult".
  */
  const prompt =
    buildClinicalPrompt({
      ...reasoningContext,
    });

  const providerResult =
    await generateJsonWithProviders({
      prompt,
      maxTokens: 750,
      validateResult: ({ text }) => {
        const normalizedResponse =
          normalizeAIResponse(
            extractJSON(text)
          );
        const responseValidation =
          validateClinicalResponse(
            normalizedResponse,
            {
              patient,
              vitals,
              symptoms,
              triageResult,
            }
          );
        if (!responseValidation.valid) {
          throw new Error(
            `Invalid clinical reasoning response: ${responseValidation.errors.join(" ")}`
          );
        }
      },
    });

  const data = providerResult.raw;

  let parsed;

  try {
    parsed = extractJSON(
      providerResult.text
    );
  } catch (error) {
    console.warn(
      "AI provider JSON parsing failed. Using deterministic fallback:",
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
      "Unsafe AI provider response rejected:",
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
      providerResult.provider === "groq"
        ? "validated-cloud-ai"
        : "validated-local-ai",

    metadata: {
      provider:
        providerResult.provider,

      model:
        providerResult.model,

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

    historicalContext: cleanStringArray(fallback.historicalContext),
    relevantChangesFromPriorAssessments: cleanStringArray(fallback.relevantChangesFromPriorAssessments),
    clinicianAttentionPoints: cleanStringArray(fallback.clinicianAttentionPoints),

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
