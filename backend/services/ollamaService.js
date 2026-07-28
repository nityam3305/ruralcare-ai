import { OLLAMA_CONFIG } from "../config/constants.js";
import { buildClinicalPrompt } from "./promptBuilder.js";

function extractJSON(text) {
  if (!text) {
    throw new Error("Ollama returned an empty response.");
  }

  const cleaned = String(text)
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");

    if (start === -1 || end === -1 || end <= start) {
      throw new Error(
        "Ollama response did not contain a valid JSON object."
      );
    }

    return JSON.parse(cleaned.slice(start, end + 1));
  }
}

async function fetchWithTimeout(
  url,
  options = {},
  timeoutMs = OLLAMA_CONFIG.requestTimeoutMs
) {
  const controller = new AbortController();

  const timeout = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } catch (error) {
    if (error.name === "AbortError") {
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
  const response = await fetchWithTimeout(
    `${OLLAMA_CONFIG.url}/api/tags`,
    {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
    },
    10000
  );

  if (!response.ok) {
    throw new Error(
      `Ollama status request failed with status ${response.status}.`
    );
  }

  const data = await response.json();

  const availableModels = Array.isArray(data.models)
    ? data.models
        .map((model) => model?.name)
        .filter(Boolean)
    : [];

  const modelAvailable = availableModels.some(
    (modelName) =>
      modelName === OLLAMA_CONFIG.model ||
      modelName.startsWith(
        `${OLLAMA_CONFIG.model}:`
      )
  );

  return {
    online: true,
    url: OLLAMA_CONFIG.url,
    configuredModel: OLLAMA_CONFIG.model,
    modelAvailable,
    availableModels,
  };
}

export async function generateClinicalReasoning(
  assessment
) {
  const prompt = buildClinicalPrompt(assessment);

  const response = await fetchWithTimeout(
    `${OLLAMA_CONFIG.url}/api/generate`,
    {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },

      body: JSON.stringify({
        model: OLLAMA_CONFIG.model,
        prompt,
        stream: false,
        format: "json",

        options: {
          temperature:
            OLLAMA_CONFIG.generationOptions
              .temperature,

          top_p:
            OLLAMA_CONFIG.generationOptions
              .topP,
        },
      }),
    }
  );

  if (!response.ok) {
    const errorText = await response.text();

    throw new Error(
      `Ollama generation failed with status ${response.status}: ${errorText}`
    );
  }

  const data = await response.json();

  if (!data.response) {
    throw new Error(
      "Ollama returned no generated content."
    );
  }

  const parsed = extractJSON(data.response);

  return {
    summary:
      typeof parsed.summary === "string"
        ? parsed.summary.trim()
        : "",

    keyConcerns: Array.isArray(
      parsed.keyConcerns
    )
      ? parsed.keyConcerns
      : [],

    suggestedQuestions: Array.isArray(
      parsed.suggestedQuestions
    )
      ? parsed.suggestedQuestions
      : [],

    metadata: {
      provider: "ollama",
      model: OLLAMA_CONFIG.model,

      totalDuration:
        data.total_duration ?? null,

      loadDuration:
        data.load_duration ?? null,

      promptEvaluationCount:
        data.prompt_eval_count ?? null,

      evaluationCount:
        data.eval_count ?? null,
    },
  };
}