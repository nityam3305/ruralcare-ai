import { buildClinicalPrompt } from "./promptBuilder.js";

const OLLAMA_URL =
  process.env.OLLAMA_URL ||
  "http://127.0.0.1:11434";

const OLLAMA_MODEL =
  process.env.OLLAMA_MODEL || "llama3.2";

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
        "No valid JSON object was found in the Ollama response."
      );
    }

    return JSON.parse(cleaned.slice(start, end + 1));
  }
}

export async function checkOllamaStatus() {
  const response = await fetch(`${OLLAMA_URL}/api/tags`);

  if (!response.ok) {
    throw new Error(
      `Ollama status request failed with status ${response.status}.`
    );
  }

  const data = await response.json();

  const models =
    data.models?.map((model) => model.name) || [];

  const modelAvailable = models.some(
    (model) =>
      model === OLLAMA_MODEL ||
      model.startsWith(`${OLLAMA_MODEL}:`)
  );

  return {
    online: true,
    url: OLLAMA_URL,
    model: OLLAMA_MODEL,
    modelAvailable,
    availableModels: models,
  };
}

export async function generateClinicalReasoning(
  assessment
) {
  const prompt = buildClinicalPrompt(assessment);

  const response = await fetch(
    `${OLLAMA_URL}/api/generate`,
    {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify({
        model: OLLAMA_MODEL,
        prompt,
        stream: false,
        format: "json",

        options: {
          temperature: 0.1,
        },
      }),
    }
  );

  if (!response.ok) {
    const details = await response.text();

    throw new Error(
      `Ollama request failed with status ${response.status}: ${details}`
    );
  }

  const data = await response.json();

  return extractJSON(data.response);
}