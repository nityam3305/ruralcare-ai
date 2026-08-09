import Groq from "groq-sdk";

import {
  CONVERSATIONAL_INTERPRETER_OFFLINE_CONFIG,
  OLLAMA_CONFIG,
  isLoopbackOllamaUrl,
} from "../config/constants.js";

const DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile";
const DEFAULT_GROQ_TIMEOUT_MS = 10000;

function cleanString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function positiveNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0
    ? number
    : fallback;
}

async function generateWithGroq({ prompt, systemPrompt, maxTokens }) {
  const apiKey = cleanString(process.env.GROQ_API_KEY);
  if (!apiKey) {
    throw new Error("GROQ_API_KEY is not configured.");
  }

  const model = cleanString(process.env.GROQ_MODEL) || DEFAULT_GROQ_MODEL;
  const client = new Groq({
    apiKey,
    timeout: positiveNumber(
      process.env.GROQ_TIMEOUT_MS,
      DEFAULT_GROQ_TIMEOUT_MS
    ),
    maxRetries: 0,
  });

  const completion = await client.chat.completions.create({
    model,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: prompt },
    ],
    temperature: 0,
    max_completion_tokens: maxTokens,
    response_format: { type: "json_object" },
  });
  const text = cleanString(completion?.choices?.[0]?.message?.content);
  if (!text) {
    throw new Error("Groq returned no generated content.");
  }

  return {
    text,
    provider: "groq",
    model: completion.model || model,
    raw: completion,
  };
}

async function generateWithOllama({ prompt, ollamaTimeoutMs }) {
  if (CONVERSATIONAL_INTERPRETER_OFFLINE_CONFIG.enabled &&
      !isLoopbackOllamaUrl(OLLAMA_CONFIG.url)) {
    throw new Error("Offline Ollama URL must be loopback-only.");
  }
  const controller = new AbortController();
  const timeoutMs = positiveNumber(
    ollamaTimeoutMs,
    OLLAMA_CONFIG.requestTimeoutMs
  );
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${OLLAMA_CONFIG.url}/api/generate`, {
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
          temperature: 0,
          top_p: Math.min(
            OLLAMA_CONFIG.generationOptions?.topP ?? 0.8,
            0.8
          ),
          seed: 42,
        },
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(
        `Ollama generation failed with status ${response.status}.`
      );
    }

    const raw = await response.json();
    const text = cleanString(raw?.response);
    if (!text) {
      throw new Error("Ollama returned no generated content.");
    }

    return {
      text,
      provider: "ollama",
      model: OLLAMA_CONFIG.model,
      raw,
    };
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error(`Ollama request timed out after ${timeoutMs} ms.`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export async function generateJsonWithProviders({
  prompt,
  systemPrompt =
    "Return only one valid JSON object. Do not use Markdown code fences or add explanatory text.",
  maxTokens = 500,
  ollamaTimeoutMs,
  validateResult,
}) {
  if (CONVERSATIONAL_INTERPRETER_OFFLINE_CONFIG.enabled) {
    const result = await generateWithOllama({ prompt, ollamaTimeoutMs });
    await validateResult?.(result);
    return result;
  }
  const providerErrors = {};

  try {
    const result = await generateWithGroq({
      prompt,
      systemPrompt,
      maxTokens,
    });
    await validateResult?.(result);
    return result;
  } catch (error) {
    providerErrors.groq = error.message;
  }

  try {
    const result = await generateWithOllama({
      prompt,
      ollamaTimeoutMs,
    });
    await validateResult?.(result);
    return result;
  } catch (error) {
    providerErrors.ollama = error.message;
  }

  const error = new Error("All configured AI providers failed.");
  error.providerErrors = providerErrors;
  throw error;
}
