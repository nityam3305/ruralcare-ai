import { buildConversationPrompt } from "./conversationPromptBuilder.js";
import { validateConversationResponse } from "./jsonValidator.js";
import { getNextQuestion } from "./questionEngine.js";
import { evaluateConversationCompletion } from "./completionEngine.js";
import { evaluateRedFlags } from "./redFlagEngine.js";
import Groq from "groq-sdk";

const DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile";
const DEFAULT_GROQ_TIMEOUT_MS = 10000;
const DEFAULT_OLLAMA_URL = "http://127.0.0.1:11434";
const DEFAULT_OLLAMA_MODEL = "llama3.2:3b";
const DEFAULT_OLLAMA_TIMEOUT_MS = 10000;
const COMPLETION_MESSAGE = "Thank you. I have enough information for the nurse to review your symptoms.";
const RED_FLAG_MESSAGE = "Some of the information you provided requires immediate nurse review. Please alert the nurse now.";

const OLLAMA_RESPONSE_SCHEMA = {
    type: "object",
    properties: {
        detectedLanguage: {
            type: "string",
        },
        patientReplyEnglish: {
            type: "string",
        },
        symptoms: {
            type: "array",
            items: {
                type: "object",
                properties: {
                    id: {
                        type: "string",
                    },
                    present: {
                        type: "boolean",
                    },
                    duration: {
                        anyOf: [
                            {
                                type: "string",
                            },
                            {
                                type: "null",
                            },
                        ],
                    },
                    severity: {
                        anyOf: [
                            {
                                type: "string",
                            },
                            {
                                type: "null",
                            },
                        ],
                    },
                    confidence: {
                        type: "number",
                        minimum: 0,
                        maximum: 1,
                    },
                    attributes: {
                        type: "object",
                    },
                },
                required: [
                    "id",
                    "present",
                    "duration",
                    "severity",
                    "confidence",
                    "attributes",
                ],
                additionalProperties: false,
            },
        },
        answeredInformation: {
            type: "array",
            items: {
                type: "object",
                properties: {
                    symptomId: {
                        anyOf: [
                            {
                                type: "string",
                            },
                            {
                                type: "null",
                            },
                        ],
                    },
                    field: {
                        type: "string",
                    },
                    value: {},
                },
                required: [
                    "symptomId",
                    "field",
                    "value",
                ],
                additionalProperties: false,
            },
        },
        conversationComplete: {
            type: "boolean",
        },
        confidence: {
            type: "number",
            minimum: 0,
            maximum: 1,
        },
    },
    required: [
        "detectedLanguage",
        "patientReplyEnglish",
        "symptoms",
        "answeredInformation",
        "conversationComplete",
        "confidence",
    ],
    additionalProperties: false,
};

function isObject(value) {
    return (
        value !== null &&
        typeof value === "object" &&
        !Array.isArray(value)
    );
}

function cleanString(value) {
    return typeof value === "string"
        ? value.trim()
        : "";
}

function normalizeConversation(conversation) {
    if (!Array.isArray(conversation)) {
        return [];
    }
    return conversation
        .filter(isObject)
        .map((message) => ({
            role:
                message.role === "assistant"
                    ? "assistant"
                    : "patient",
            content: cleanString(
                message.content ??
                message.originalText ??
                message.message ??
                message.text
            ),
            questionKey:
                cleanString(message.questionKey) ||
                null,
            timestamp:
                message.timestamp ??
                null,
        }))
        .filter(
            (message) =>
                message.content
        );
}

function normalizeExistingSymptoms(existingSymptoms) {
    if (!Array.isArray(existingSymptoms)) {
        return [];
    }
    return existingSymptoms
        .filter(isObject)
        .map((symptom) => ({
            ...symptom,
            id:
                cleanString(
                    symptom.id
                ),
            name:
                cleanString(
                    symptom.name
                ) || null,
            present:
                symptom.present !==
                false,
            duration:
                symptom.duration ??
                null,
            severity:
                symptom.severity ??
                null,
            confidence:
                typeof symptom.confidence ===
                    "number"
                    ? symptom.confidence
                    : null,
            attributes:
                isObject(
                    symptom.attributes
                )
                    ? {
                        ...symptom.attributes,
                    }
                    : {},
        }))
        .filter(
            (symptom) =>
                symptom.id
        );
}

function mergeAttributes(existingAttributes, newAttributes) {
    const existing =
        isObject(
            existingAttributes
        )
            ? existingAttributes
            : {};
    const incoming =
        isObject(
            newAttributes
        )
            ? newAttributes
            : {};
    const merged = {
        ...existing,
    };
    for (
        const [key, value] of
        Object.entries(incoming)
    ) {
        if (
            value !== null &&
            value !== undefined &&
            value !== ""
        ) {
            merged[key] =
                value;
        }
    }
    return merged;
}

function mergeOneSymptom(existingSymptom, newSymptom) {
    if (!existingSymptom) {
        return {
            ...newSymptom,
            present:
                newSymptom.present !==
                false,
            duration:
                newSymptom.duration ??
                null,
            severity:
                newSymptom.severity ??
                null,
            attributes:
                isObject(
                    newSymptom.attributes
                )
                    ? {
                        ...newSymptom.attributes,
                    }
                    : {},
        };
    }
    return {
        ...existingSymptom,
        ...newSymptom,
        id:
            existingSymptom.id,
        name:
            newSymptom.name ??
            existingSymptom.name ??
            existingSymptom.id,
        present:
            typeof newSymptom.present ===
                "boolean"
                ? newSymptom.present
                : existingSymptom.present !==
                false,
        duration:
            newSymptom.duration ??
            existingSymptom.duration ??
            null,
        severity:
            newSymptom.severity ??
            existingSymptom.severity ??
            null,
        confidence:
            typeof newSymptom.confidence ===
                "number"
                ? newSymptom.confidence
                : existingSymptom.confidence ??
                null,
        attributes:
            mergeAttributes(
                existingSymptom.attributes,
                newSymptom.attributes
            ),
    };
}

function mergeSymptoms(existingSymptoms, extractedSymptoms) {
    const symptomMap =
        new Map();
    const normalizedExisting =
        normalizeExistingSymptoms(
            existingSymptoms
        );
    for (
        const symptom of
        normalizedExisting
    ) {
        symptomMap.set(
            symptom.id,
            symptom
        );
    }
    if (
        Array.isArray(
            extractedSymptoms
        )
    ) {
        for (
            const symptom of
            extractedSymptoms
        ) {
            if (!isObject(symptom)) {
                continue;
            }
            const symptomId =
                cleanString(
                    symptom.id
                );
            if (!symptomId) {
                continue;
            }
            const existingSymptom =
                symptomMap.get(
                    symptomId
                );
            symptomMap.set(
                symptomId,
                mergeOneSymptom(
                    existingSymptom,
                    {
                        ...symptom,
                        id: symptomId,
                    }
                )
            );
        }
    }
    return Array.from(
        symptomMap.values()
    );
}

function removeMarkdownCodeFence(text) {
    const cleaned =
        cleanString(text);
    if (
        !cleaned.startsWith(
            "```"
        )
    ) {
        return cleaned;
    }
    return cleaned
        .replace(
            /^```(?:json)?\s*/i,
            ""
        )
        .replace(
            /\s*```$/i,
            ""
        )
        .trim();
}

function extractJsonText(text) {
    const cleaned =
        removeMarkdownCodeFence(
            text
        );
    if (!cleaned) {
        throw new Error(
            "The language model returned an empty response."
        );
    }
    try {
        JSON.parse(cleaned);
        return cleaned;
    } catch {
        // Try extracting JSON from surrounding text.
    }
    const firstBrace =
        cleaned.indexOf("{");
    const lastBrace =
        cleaned.lastIndexOf(
            "}"
        );
    if (
        firstBrace === -1 ||
        lastBrace === -1 ||
        lastBrace <= firstBrace
    ) {
        throw new Error(
            "The language model did not return a valid JSON object."
        );
    }
    return cleaned.slice(
        firstBrace,
        lastBrace + 1
    );
}

function parseModelResponse(text) {
    const jsonText =
        extractJsonText(text);
    try {
        return JSON.parse(
            jsonText
        );
    } catch (error) {
        throw new Error(
            `Unable to parse the language model response: ${error.message}`
        );
    }
}

function getConfiguredGroqTimeout() {
    const configuredTimeout =
        Number(
            process.env
                .GROQ_TIMEOUT_MS
        );
    if (
        Number.isFinite(
            configuredTimeout
        ) &&
        configuredTimeout >
        0
    ) {
        return configuredTimeout;
    }
    return DEFAULT_GROQ_TIMEOUT_MS;
}

async function callGroq(prompt) {
    const apiKey =
        cleanString(
            process.env
                .GROQ_API_KEY
        );
    if (!apiKey) {
        throw new Error(
            "GROQ_API_KEY is missing from the backend .env file."
        );
    }
    const model =
        cleanString(
            process.env
                .GROQ_MODEL
        ) ||
        DEFAULT_GROQ_MODEL;
    const timeoutMilliseconds =
        getConfiguredGroqTimeout();
    const groq =
        new Groq({
            apiKey,
            timeout:
                timeoutMilliseconds,
            maxRetries:
                0,
        });
    try {
        const completion =
            await groq.chat.completions.create({
                model,
                messages: [
                    {
                        role: "system",
                        content:
                            "Return only one valid JSON object. Do not use Markdown code fences or add explanatory text.",
                    },
                    {
                        role: "user",
                        content: prompt,
                    },
                ],
                temperature:
                    0,
                max_completion_tokens:
                    250,
                response_format: {
                    type:
                        "json_object",
                },
            });
        const generatedText =
            cleanString(
                completion
                    ?.choices
                    ?.[0]
                    ?.message
                    ?.content
            );
        if (!generatedText) {
            throw new Error(
                "Groq returned a response without generated text."
            );
        }
        return {
            text:
                generatedText,
            model:
                completion.model ||
                model,
        };
    } catch (error) {
        if (
            error?.name ===
            "APIConnectionTimeoutError"
        ) {
            throw new Error(
                `Groq took longer than ${timeoutMilliseconds} ms to respond.`
            );
        }
        throw error;
    }
}

function getConfiguredTimeout() {
    const configuredTimeout =
        Number(
            process.env
                .OLLAMA_TIMEOUT_MS
        );
    if (
        Number.isFinite(
            configuredTimeout
        ) &&
        configuredTimeout >
        0
    ) {
        return configuredTimeout;
    }
    return DEFAULT_OLLAMA_TIMEOUT_MS;
}

async function callOllama(prompt) {
    const baseUrl =
        cleanString(
            process.env
                .OLLAMA_URL
        ) ||
        DEFAULT_OLLAMA_URL;
    const model =
        cleanString(
            process.env
                .OLLAMA_MODEL
        ) ||
        DEFAULT_OLLAMA_MODEL;
    const timeoutMilliseconds =
        getConfiguredTimeout();
    const controller =
        new AbortController();
    const timeout =
        setTimeout(() => {
            controller.abort();
        }, timeoutMilliseconds);
    try {
        const response =
            await fetch(
                `${baseUrl.replace(
                    /\/$/,
                    ""
                )}/api/generate`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type":
                            "application/json",
                    },
                    body: JSON.stringify({
                        model,
                        prompt,
                        stream: false,
                        format: "json",
                        keep_alive: "30m",
                        options: {
                            temperature: 0,
                            num_predict: 120,
                            num_ctx: 2048,
                        },
                    }),
                    signal:
                        controller.signal,
                }
            );
        if (!response.ok) {
            const responseText =
                await response.text();
            throw new Error(
                `Ollama request failed with status ${response.status}: ${responseText}`
            );
        }
        const data =
            await response.json();
        const generatedText =
            cleanString(
                data.response
            );
        if (!generatedText) {
            throw new Error(
                "Ollama returned a response without generated text."
            );
        }
        return generatedText;
    } catch (error) {
        if (
            error.name ===
            "AbortError"
        ) {
            throw new Error(
                `Ollama took longer than ${timeoutMilliseconds} ms to respond.`
            );
        }
        throw error;
    } finally {
        clearTimeout(
            timeout
        );
    }
}

function getLastAssistantQuestion(conversation) {
    for (
        let index =
            conversation.length -
            1;
        index >= 0;
        index -= 1
    ) {
        const message =
            conversation[index];
        if (
            message.role ===
            "assistant" &&
            cleanString(
                message.questionKey
            )
        ) {
            return message;
        }
    }
    return null;
}

function applyAnswerToPreviousQuestion({
    symptoms,
    conversation,
    answeredInformation,
}) {
    const lastQuestion =
        getLastAssistantQuestion(
            conversation
        );
    if (
        !lastQuestion
            ?.questionKey
    ) {
        return symptoms;
    }
    const parts =
        lastQuestion.questionKey
            .split(":")
            .filter(Boolean);

    let symptomId = null;
    let field = null;

    if (
        parts.length >= 3 &&
        parts[0] === "symptom"
    ) {
        symptomId = parts[1];
        field = parts
            .slice(2)
            .join(":");
    } else if (
        parts.length >= 2
    ) {
        symptomId = parts[0];
        field = parts
            .slice(1)
            .join(":");
    }
    if (
        !symptomId ||
        !field ||
        symptomId ===
        "general"
    ) {
        return symptoms;
    }
    const information =
        Array.isArray(
            answeredInformation
        )
            ? answeredInformation
            : [];
    const matchingAnswer =
        information.find(
            (item) => {
                if (
                    typeof item ===
                    "string"
                ) {
                    return (
                        item === field
                    );
                }
                return (
                    isObject(item) &&
                    (!item.symptomId ||
                        item.symptomId ===
                        symptomId) &&
                    item.field ===
                    field
                );
            }
        );
    if (
        !matchingAnswer ||
        typeof matchingAnswer ===
        "string"
    ) {
        return symptoms;
    }
    const answerValue =
        matchingAnswer.value ??
        matchingAnswer.answer ??
        null;
    if (
        answerValue === null ||
        answerValue === undefined ||
        answerValue === ""
    ) {
        return symptoms;
    }
    return symptoms.map(
        (symptom) => {
            if (
                symptom.id !==
                symptomId
            ) {
                return symptom;
            }
            if (
                field ===
                "duration"
            ) {
                return {
                    ...symptom,
                    duration:
                        answerValue,
                };
            }
            if (
                field ===
                "severity"
            ) {
                return {
                    ...symptom,
                    severity:
                        answerValue,
                };
            }
            return {
                ...symptom,
                attributes: {
                    ...(isObject(
                        symptom.attributes
                    )
                        ? symptom.attributes
                        : {}),
                    [field]:
                        answerValue,
                },
            };
        }
    );
}

function createAssistantMessage({
    redFlagResult,
    completionResult,
    nextQuestion,
}) {
    if (redFlagResult.interruptConversation) {
        return RED_FLAG_MESSAGE;
    }
    if (completionResult.conversationComplete) {
        return COMPLETION_MESSAGE;
    }
    if (nextQuestion?.message) {
        return nextQuestion.message;
    }
    return COMPLETION_MESSAGE;
}

function buildTranslationPrompt({
    englishMessage,
    targetLanguage,
}) {
    return `
Translate the following healthcare-assistant message from English into ${targetLanguage}.
STRICT RULES
- Translate only the supplied message.
- Preserve the exact meaning.
- Do not add another question.
- Do not remove information.
- Do not diagnose.
- Do not recommend treatment or medication.
- Use simple, polite, natural language.
- Return exactly one valid JSON object.
- Do not use Markdown.
ENGLISH MESSAGE
${englishMessage}
EXPECTED JSON FORMAT
{
 "assistantMessage": "translated message"
}
Return only the JSON object.
`.trim();
}

function readTranslatedMessage(rawText) {
    const parsed =
        parseModelResponse(rawText);
    return cleanString(
        parsed?.assistantMessage
    );
}

async function translateAssistantMessage({
    englishMessage,
    targetLanguage,
    preferredSource,
}) {
    const cleanEnglishMessage =
        cleanString(englishMessage);
    const cleanTargetLanguage =
        cleanString(targetLanguage) ||
        "English";
    if (!cleanEnglishMessage) {
        return {
            message: "",
            source: "none",
            model: null,
        };
    }
    if (
        cleanTargetLanguage.toLowerCase() ===
        "english"
    ) {
        return {
            message: cleanEnglishMessage,
            source: "deterministic-english",
            model: null,
        };
    }
    const prompt =
        buildTranslationPrompt({
            englishMessage:
                cleanEnglishMessage,
            targetLanguage:
                cleanTargetLanguage,
        });
    const providers =
        preferredSource === "ollama"
            ? ["ollama", "groq"]
            : ["groq", "ollama"];
    const errors = {};
    for (const provider of providers) {
        try {
            if (provider === "groq") {
                const result =
                    await callGroq(prompt);
                const translated =
                    readTranslatedMessage(
                        result.text
                    );
                if (translated) {
                    return {
                        message:
                            translated,
                        source:
                            "groq",
                        model:
                            result.model,
                    };
                }
            } else {
                const rawText =
                    await callOllama(
                        prompt
                    );
                const translated =
                    readTranslatedMessage(
                        rawText
                    );
                if (translated) {
                    return {
                        message:
                            translated,
                        source:
                            "ollama",
                        model:
                            cleanString(
                                process.env
                                    .OLLAMA_MODEL
                            ) ||
                            DEFAULT_OLLAMA_MODEL,
                    };
                }
            }
        } catch (error) {
            errors[provider] =
                error.message;
            console.warn(
                `${provider} translation failed:`,
                error.message
            );
        }
    }
    return {
        message:
            cleanEnglishMessage,
        source:
            "deterministic-english-fallback",
        model:
            null,
        errors,
    };
}

function addDeterministicSymptomMatches({
    patientMessage,
    symptoms,
}) {
    const text = cleanString(
        patientMessage
    ).toLowerCase();

    const result = Array.isArray(symptoms)
        ? [...symptoms]
        : [];

    const hasSymptom = (id) =>
        result.some(
            (symptom) => symptom?.id === id
        );

    const addSymptom = (
        id,
        name,
        confidence = 0.99
    ) => {
        if (hasSymptom(id)) {
            return;
        }

        result.push({
            id,
            name,
            present: true,
            duration: null,
            severity: null,
            confidence,
            attributes: {},
        });
    };

    if (
        text.includes("તાવ") ||
        text.includes("fever") ||
        text.includes("बुखार") ||
        text.includes("बुखार")
    ) {
        addSymptom(
            "fever",
            "Fever"
        );
    }

    if (
        text.includes("ઉધરસ") ||
        text.includes("ખાંસી") ||
        text.includes("cough") ||
        text.includes("खांसी")
    ) {
        addSymptom(
            "cough",
            "Cough"
        );
    }

    if (
        text.includes("શ્વાસ") ||
        text.includes("સાंस") ||
        text.includes("breathing difficulty") ||
        text.includes("shortness of breath")
    ) {
        addSymptom(
            "breathingDifficulty",
            "Breathing difficulty"
        );
    }

    if (
        text.includes("છાતી") ||
        text.includes("સીने") ||
        text.includes("chest pain")
    ) {
        addSymptom(
            "chestPain",
            "Chest pain"
        );
    }

    if (
        text.includes("ઉલ્ટી") ||
        text.includes("vomit") ||
        text.includes("उल्टी")
    ) {
        addSymptom(
            "vomiting",
            "Vomiting"
        );
    }

    if (
        text.includes("ઝાડા") ||
        text.includes("diarrhea") ||
        text.includes("दस्त")
    ) {
        addSymptom(
            "diarrhea",
            "Diarrhea"
        );
    }

    if (
        text.includes("નબળાઈ") ||
        text.includes("અશક્તિ") ||
        text.includes("weakness") ||
        text.includes("कमजोरी")
    ) {
        addSymptom(
            "weakness",
            "Weakness"
        );
    }

    if (
        text.includes("માથાનો દુખાવો") ||
        text.includes("માથું દુખે") ||
        text.includes("માથામાં દુખાવો") ||
        text.includes("headache") ||
        text.includes("head pain") ||
        text.includes("pain in my head")
    ) {
        addSymptom(
            "headache",
            "Headache"
        );
    }

    if (
        text.includes("ચક્કર") ||
        text.includes("ચક્કર આવે") ||
        text.includes("માથું ચક્કરાય") ||
        text.includes("dizziness") ||
        text.includes("dizzy") ||
        text.includes("lightheaded") ||
        text.includes("room spinning")
    ) {
        addSymptom(
            "dizziness",
            "Dizziness"
        );
    }

    if (
        text.includes("પેટમાં દુખાવો") ||
        text.includes("પેટ દુખે") ||
        text.includes("પેટમાં દુખે") ||
        text.includes("abdominal pain") ||
        text.includes("stomach pain") ||
        text.includes("belly pain") ||
        text.includes("pain in stomach")
    ) {
        addSymptom(
            "abdominalPain",
            "Abdominal pain"
        );
    }

    return result;
}

const LOCALIZED_QUESTIONS = {
    Gujarati: {
        "system:completion":
            "આભાર. તમારી માહિતી નર્સને મોકલી દેવામાં આવી છે, તેઓ ટૂંક સમયમાં તમારી તપાસ કરશે.",

        "system:red_flag":
            "તમારી તબિયત જોતા તાત્કાલિક સારવારની જરૂર છે. કૃપા કરીને હમણાં જ નર્સ કે ડોક્ટરને મળો.",

        "symptom:fever:duration":
            "તમને તાવ કેટલા દિવસથી છે?",

        "symptom:fever:severity":
            "તમને કેટલો તાવ રહે છે: થોડો, મધ્યમ કે વધારે?",

        "symptom:cough:duration":
            "તમને કેટલા સમયથી ઉધરસ છે?",

        "symptom:cough:type":
            "તમને સૂકી ઉધરસ છે કે કફવાળી?",

        "symptom:cough:blood":
            "શું ઉધરસ ખાતી વખતે કે કફમાં લોહી આવે છે?",

        "symptom:weakness:duration":
            "તમને કેટલા સમયથી નબળાઈ કે અશક્તિ લાગે છે?",

        "symptom:weakness:severity":
            "અશક્તિ કેટલી છે: થોડી, મધ્યમ કે વધારે?",

        "symptom:weakness:walkingDifficulty":
            "શું તમે જાતે ઊભા રહી શકો છો અને ચાલી શકો છો?",

        "symptom:breathingDifficulty:duration":
            "તમને શ્વાસ ચડવાની કે શ્વાસ લેવામાં તકલીફ કેટલા સમયથી છે?",

        "symptom:breathingDifficulty:severity":
            "શ્વાસની તકલીફ કેટલી છે: થોડી, મધ્યમ કે વધારે?",

        "symptom:breathingDifficulty:atRest":
            "શું બેઠા હોય કે આરામ કરતા હોય ત્યારે પણ શ્વાસ ચડે છે?",

        "symptom:chestPain:duration":
            "તમને છાતીમાં કેટલા સમયથી દુખે છે?",

        "symptom:chestPain:severity":
            "છાતીમાં કેટલો દુખાવો થાય છે: થોડો, મધ્યમ કે સખત?",

        "symptom:chestPain:radiation":
            "શું આ દુખાવો તમારા હાથ, પીઠ, ગળા કે જડબા તરફ જાય છે?",

        "symptom:vomiting:duration":
            "તમને કેટલા સમયથી ઉલટીઓ થાય છે?",

        "symptom:vomiting:frequency":
            "તમને આખા દિવસમાં કેટલી વાર ઉલટી થાય છે?",

        "symptom:vomiting:blood":
            "શું ઉલટીમાં લોહી પડે છે?",

        "symptom:diarrhea:duration":
            "તમને કેટલા સમયથી ઝાડા (પેટ બગડવું) થઈ ગયા છે?",

        "symptom:diarrhea:frequency":
            "તમને દિવસમાં કેટલી વાર ઝાડા જવું પડે છે?",

        "symptom:diarrhea:blood":
            "શું સંડાસમાં (ઝાડામાં) લોહી પડે છે?",

        "symptom:headache:duration":
            "તમારું માથું કેટલા સમયથી દુખે છે?",

        "symptom:headache:severity":
            "માથું કેટલું દુખે છે: થોડું, મધ્યમ કે સખત?",

        "symptom:headache:suddenOnset":
            "શું માથું એકદમ જ દુખવાનું ચાલુ થઈ ગયું હતું?",

        "symptom:dizziness:duration":
            "તમને કેટલા સમયથી ચક્કર આવે છે?",

        "symptom:dizziness:fainting":
            "શું તમને ચક્કર ખાઈને પડી ગયા હોય કે આંખે અંધારા આવ્યા હોય એવું બન્યું છે?",

        "symptom:abdominalPain:duration":
            "તમને પેટમાં કેટલા સમયથી દુખે છે?",

        "symptom:abdominalPain:severity":
            "પેટમાં કેટલું દુખે છે: થોડું, મધ્યમ કે સખત?",

        "symptom:abdominalPain:location":
            "પેટમાં બરાબર કઈ જગ્યાએ દુખે છે? (ઉપર, નીચે, ડાબી કે જમણી બાજુ)",

        "general:additionalSymptoms":
            "શું આના સિવાય તમને બીજી કોઈ તકલીફ કે બીમારી છે?",
    },
};

function getDeterministicLocalizedQuestion({
    questionKey,
    language,
    englishMessage,
}) {
    const selectedLanguage =
        cleanString(language) ||
        "English";

    const key =
        cleanString(questionKey);

    if (
        selectedLanguage === "English" ||
        !key
    ) {
        return null;
    }

    return (
        LOCALIZED_QUESTIONS[
            selectedLanguage
        ]?.[key] ||
        null
    );
}

export async function generateConversationTurn({
    patient = {},
    vitals = {},
    conversation = [],
    existingSymptoms = [],
    patientMessage = "",
    language = "English",
}) {
    const startedAt =
        Date.now();
    const safePatient =
        isObject(patient)
            ? patient
            : {};
    const safeVitals =
        isObject(vitals)
            ? vitals
            : {};
    const normalizedConversation =
        normalizeConversation(
            conversation
        );
    const normalizedSymptoms =
        normalizeExistingSymptoms(
            existingSymptoms
        );
    const cleanPatientMessage =
        cleanString(
            patientMessage
        );
    const selectedLanguage =
        cleanString(language) ||
        cleanString(
            safePatient.language
        ) ||
        "English";
    if (!cleanPatientMessage) {
        throw new Error(
            "A patient message is required to generate a conversation turn."
        );
    }
    const prompt =
        buildConversationPrompt({
            patient:
                safePatient,
            vitals:
                safeVitals,
            conversation:
                normalizedConversation,
            existingSymptoms:
                normalizedSymptoms,
            patientMessage:
                cleanPatientMessage,
            language:
                selectedLanguage,
        });
    let rawModelResponse =
        "";
    let modelSource =
        "";
    let modelName =
        "";
    try {
        const groqResult =
            await callGroq(
                prompt
            );
        rawModelResponse =
            groqResult.text;
        modelSource =
            "groq";
        modelName =
            groqResult.model;
    } catch (groqError) {
        console.warn(
            "Groq conversation request failed. Falling back to Ollama:",
            groqError.message
        );
        try {
            rawModelResponse =
                await callOllama(
                    prompt
                );
            modelSource =
                "ollama";
            modelName =
                cleanString(
                    process.env
                        .OLLAMA_MODEL
                ) ||
                DEFAULT_OLLAMA_MODEL;
        } catch (ollamaError) {
            console.warn(
                "Ollama conversation request failed. Using deterministic fallback:",
                ollamaError.message
            );
            const fallback =
                await createConversationFallback({
                    patient:
                        safePatient,
                    vitals:
                        safeVitals,
                    conversation:
                        normalizedConversation,
                    existingSymptoms:
                        normalizedSymptoms,
                    patientMessage:
                        cleanPatientMessage,
                    language:
                        selectedLanguage,
                });
            return {
                ...fallback,
                metadata: {
                    ...fallback.metadata,
                    processingTimeMs:
                        Date.now() -
                        startedAt,
                    providerErrors: {
                        groq:
                            groqError.message,
                        ollama:
                            ollamaError.message,
                    },
                },
            };
        }
    }
    const parsedModelResponse =
        parseModelResponse(
            rawModelResponse
        );
    const validatedResponse =
        validateConversationResponse(
            parsedModelResponse
        );
    const extractedSymptoms =
        addDeterministicSymptomMatches({
            patientMessage:
                cleanPatientMessage,

            symptoms:
                validatedResponse.symptoms,
        });

    let mergedSymptoms =
        mergeSymptoms(
            normalizedSymptoms,
            extractedSymptoms
        );
    mergedSymptoms =
        applyAnswerToPreviousQuestion({
            symptoms:
                mergedSymptoms,
            conversation:
                normalizedConversation,
            answeredInformation:
                validatedResponse
                    .answeredInformation,
        });
    const redFlagResult =
        evaluateRedFlags({
            symptoms:
                mergedSymptoms,
            vitals:
                safeVitals,
        });
    const completionResult =
        evaluateConversationCompletion({
            symptoms:
                mergedSymptoms,
        });
    let nextQuestion =
        null;
    if (
        !redFlagResult
            .interruptConversation &&
        !completionResult
            .conversationComplete
    ) {
        nextQuestion =
            getNextQuestion({
                patient:
                    safePatient,

                vitals:
                    safeVitals,

                symptoms:
                    mergedSymptoms,

                conversation:
                    normalizedConversation,

                patientMessage:
                    cleanPatientMessage,
            });
    }
    const conversationComplete =
        redFlagResult
            .interruptConversation ||
        completionResult
            .conversationComplete ||
        nextQuestion ===
        null;
    const assistantMessage =
        createAssistantMessage({
            redFlagResult,
            completionResult: {
                ...completionResult,
                conversationComplete,
            },
            nextQuestion,
        });
    const preferredLanguage =
        cleanString(
            safePatient.language
        ) ||
        selectedLanguage ||
        "English";

    const detectedLanguage =
        cleanString(
            validatedResponse.detectedLanguage
        ) ||
        preferredLanguage;

    let lookupKey = null;
    if (redFlagResult.interruptConversation) {
        lookupKey = "system:red_flag";
    } else if (completionResult.conversationComplete) {
        lookupKey = "system:completion";
    } else if (nextQuestion?.questionKey) {
        lookupKey = nextQuestion.questionKey;
    }

    let finalAssistantMessage = getDeterministicLocalizedQuestion({
        questionKey: lookupKey,
        language: preferredLanguage,
        englishMessage: assistantMessage
    });

    let translationMetadata = {
        source: "deterministic-dictionary",
        model: null,
        errors: null
    };

    if (!finalAssistantMessage) {
        const translatedAssistant = await translateAssistantMessage({
            englishMessage: assistantMessage,
            targetLanguage: preferredLanguage,
            preferredSource: modelSource,
        });
        
        finalAssistantMessage = translatedAssistant.message || assistantMessage;
        
        translationMetadata = {
            source: translatedAssistant.source,
            model: translatedAssistant.model,
            errors: translatedAssistant.errors ?? null
        };
    }

    return {
        detectedLanguage,

        responseLanguage:
            preferredLanguage,

        assistantMessage:
            finalAssistantMessage,

        assistantMessageEnglish:
            assistantMessage,
        questionKey:
            redFlagResult
                .interruptConversation ||
            conversationComplete
                ? null
                : nextQuestion
                    ?.questionKey ??
                null,
        questionType:
            redFlagResult
                .interruptConversation ||
            conversationComplete
                ? null
                : nextQuestion
                    ?.questionType ??
                null,
        patientReplyEnglish:
            validatedResponse
                .patientReplyEnglish,
        symptoms:
            mergedSymptoms,
        answeredInformation:
            validatedResponse
                .answeredInformation,
        conversationComplete,
        completion: {
            ...completionResult,
            conversationComplete,
        },
        redFlags:
            redFlagResult,
        requiresNurseReview:
            redFlagResult
                .hasRedFlag,
        metadata: {
            model:
                modelName,
            processingTimeMs:
                Date.now() -
                startedAt,
            source:
                modelSource,
            language:
                preferredLanguage,

            detectedLanguage:
                detectedLanguage,

            responseLanguage:
                preferredLanguage,
            translationSource:
                translationMetadata.source,
            translationModel:
                translationMetadata.model,
            translationErrors:
                translationMetadata.errors,
        },
    };
}

/**
 * Deterministic fallback used when Ollama is unavailable.
 */
export async function createConversationFallback({
    patient = {},
    vitals = {},
    conversation = [],
    existingSymptoms = [],
    patientMessage = "",
    language = "English",
}) {
    const safePatient =
        isObject(patient)
            ? patient
            : {};
    const safeVitals =
        isObject(vitals)
            ? vitals
            : {};
    const normalizedConversation =
        normalizeConversation(
            conversation
        );
    const normalizedSymptoms =
        addDeterministicSymptomMatches({
            patientMessage,
            symptoms:
                normalizeExistingSymptoms(
                    existingSymptoms
                ),
        });
    const selectedLanguage =
        cleanString(language) ||
        cleanString(
            safePatient.language
        ) ||
        "English";
    const redFlagResult =
        evaluateRedFlags({
            symptoms:
                normalizedSymptoms,
            vitals:
                safeVitals,
        });
    const completionResult =
        evaluateConversationCompletion({
            symptoms:
                normalizedSymptoms,
        });
    let nextQuestion =
        null;
    if (
        !redFlagResult
            .interruptConversation &&
        !completionResult
            .conversationComplete
    ) {
        nextQuestion =
            getNextQuestion({
                patient:
                    safePatient,

                vitals:
                    safeVitals,

                symptoms:
                    normalizedSymptoms,

                conversation:
                    normalizedConversation,

                patientMessage:
                    cleanString(patientMessage),
            });
    }
    const conversationComplete =
        redFlagResult
            .interruptConversation ||
        completionResult
            .conversationComplete ||
        nextQuestion ===
        null;
    const assistantMessage =
        createAssistantMessage({
            redFlagResult,
            completionResult: {
                ...completionResult,
                conversationComplete,
            },
            nextQuestion,
        });

    let lookupKey = null;
    if (redFlagResult.interruptConversation) {
        lookupKey = "system:red_flag";
    } else if (completionResult.conversationComplete) {
        lookupKey = "system:completion";
    } else if (nextQuestion?.questionKey) {
        lookupKey = nextQuestion.questionKey;
    }

    let finalAssistantMessage = getDeterministicLocalizedQuestion({
        questionKey: lookupKey,
        language: selectedLanguage,
        englishMessage: assistantMessage
    });

    let translationMetadata = {
        source: "deterministic-dictionary",
        model: null,
        errors: null
    };

    if (!finalAssistantMessage) {
        const translatedAssistant = await translateAssistantMessage({
            englishMessage: assistantMessage,
            targetLanguage: selectedLanguage,
            preferredSource: "groq",
        });

        finalAssistantMessage = translatedAssistant.message || assistantMessage;

        translationMetadata = {
            source: translatedAssistant.source,
            model: translatedAssistant.model,
            errors: translatedAssistant.errors ?? null
        };
    }

    return {
        detectedLanguage:
            selectedLanguage,

        responseLanguage:
            selectedLanguage,

        assistantMessage:
            finalAssistantMessage,

        assistantMessageEnglish:
            assistantMessage,
        questionKey:
            redFlagResult
                .interruptConversation ||
            conversationComplete
                ? null
                : nextQuestion
                    ?.questionKey ??
                null,
        questionType:
            redFlagResult
                .interruptConversation ||
            conversationComplete
                ? null
                : nextQuestion
                    ?.questionType ??
                null,
        patientReplyEnglish:
            cleanString(
                patientMessage
            ),
        symptoms:
            normalizedSymptoms,
        answeredInformation:
            [],
        conversationComplete,
        completion: {
            ...completionResult,
            conversationComplete,
        },
        redFlags:
            redFlagResult,
        requiresNurseReview:
            redFlagResult
                .hasRedFlag,
        metadata: {
            model: null,
            processingTimeMs: 0,
            source:
                "deterministic-fallback",
            language:
                selectedLanguage,

            detectedLanguage:
                selectedLanguage,

            responseLanguage:
                selectedLanguage,

            translationSource:
                translationMetadata.source,

            translationModel:
                translationMetadata.model,

            translationErrors:
                translationMetadata.errors,
        },
    };
}
