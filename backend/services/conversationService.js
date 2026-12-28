import { buildConversationPrompt } from "./conversationPromptBuilder.js";
import { validateConversationResponse } from "./jsonValidator.js";
import { getCandidateQuestions, getNextQuestion } from "./questionEngine.js";
import { evaluateConversationCompletion } from "./completionEngine.js";
import { evaluateRedFlags } from "./redFlagEngine.js";
import { generateJsonWithProviders } from "./aiProvider.js";
import { augmentWithDeterministicSymptoms } from "./symptomExtractor.js";
import { applyEvidenceState, createEvidence } from "./symptomEvidence.js";
import { runValidatedConversationInterpreter } from "./conversationalInterpreter.js";
import {
    analyzeQuestionEcho,
    getPreviousQuestionTarget,
    shouldClarifyUnresolvedAnswer,
    validateFieldAnswer,
} from "./answerValidator.js";
import Groq from "groq-sdk";
import { normalizeClinicalText } from "../utils/textNormalizer.js";
import { getCatalogEntry } from "../config/symptomCatalog.js";
import { evaluateImmediateCriticalSafety } from "./triageEngine.js";
import { interpretContextualAnswerWithProvider, validateContextualProviderResult, validateNormalizedContextualValue } from "./contextualAnswerInterpreter.js";
import { translateText, translationMetadata as safeTranslationMetadata } from "./translationService.js";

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
            messageId:
                cleanString(message.messageId ?? message.id) ||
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
        .map((symptom) => applyEvidenceState({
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
        return applyEvidenceState({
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
        });
    }
    const merged = {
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
        onset:
            newSymptom.onset ??
            existingSymptom.onset ??
            null,
        progression:
            newSymptom.progression ??
            existingSymptom.progression ??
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
        evidence: null,
        assertionHistory: [],
    };
    return applyEvidenceState(merged, [
        ...(Array.isArray(existingSymptom.assertionHistory)
            ? existingSymptom.assertionHistory
            : []),
        ...(Array.isArray(newSymptom.assertionHistory)
            ? newSymptom.assertionHistory
            : newSymptom.evidence ? [newSymptom.evidence] : []),
    ]);
}

function getPatientMessageContext(conversation, patientMessage) {
    for (let index = conversation.length - 1; index >= 0; index -= 1) {
        const message = conversation[index];
        if (message.role === "patient" && message.content === patientMessage) {
            return {
                messageId: message.messageId,
                timestamp: message.timestamp,
            };
        }
    }
    return { messageId: null, timestamp: null };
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

function applyAnswerToPreviousQuestion({
    symptoms,
    conversation,
    answeredInformation,
    patientText,
    echoOnly = false,
}) {
    const target = getPreviousQuestionTarget(conversation);
    const symptomId = target?.symptomId;
    const field = target?.field;
    if (echoOnly || !field) {
        return { symptoms, answerAccepted: false, target };
    }
    if (target.questionKey === "general:additionalSymptoms") {
        const matchingAnswer = Array.isArray(answeredInformation)
            ? answeredInformation.find((item) => isObject(item) &&
                item.field === "additionalSymptoms")
            : null;
        const modelValue = matchingAnswer
            ? matchingAnswer.value ?? matchingAnswer.answer ?? null
            : null;
        const validation = matchingAnswer
            ? validateNormalizedContextualValue(field, modelValue)
            : validateFieldAnswer({ field, patientText });
        return validation.valid
            ? { symptoms, answerAccepted: true, acceptedValue: validation.value, target,
                additionalSymptomsAnswer: validation.value }
            : { symptoms, answerAccepted: false, target };
    }
    if (!symptomId || symptomId === "general") return { symptoms, answerAccepted: false, target };
    const targetSymptom = symptoms.find((symptom) => symptom.id === symptomId);
    if (targetSymptom?.present === false) {
        return { symptoms, answerAccepted: false, target, targetDenied: true };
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
    const hasNormalizedValue = matchingAnswer && typeof matchingAnswer !== "string" &&
        (Object.hasOwn(matchingAnswer, "value") || Object.hasOwn(matchingAnswer, "answer"));
    const modelValue = hasNormalizedValue
        ? matchingAnswer.value ?? matchingAnswer.answer
        : null;
    const validation = hasNormalizedValue
        ? validateNormalizedContextualValue(field, modelValue)
        : validateFieldAnswer({ field, patientText });
    if (!validation.valid) {
        return { symptoms, answerAccepted: false, target };
    }
    const answerValue = validation.value;
    const updatedSymptoms = symptoms.map(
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
            if (field === "currentStatus") {
                return {
                    ...symptom,
                    present: answerValue,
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
    return { symptoms: updatedSymptoms, answerAccepted: true, acceptedValue: answerValue, target };
}

function safeProviderFailureCategory(error) {
    const messages = [error?.message, ...Object.values(error?.providerErrors || {})]
        .filter((value) => typeof value === "string").join(" ").toLowerCase();
    if (/401|403|auth|api key/.test(messages)) return "authentication";
    if (/429|rate limit/.test(messages)) return "rate_limit";
    if (/timeout|timed out|abort/.test(messages)) return "timeout";
    if (/invalid|parse|json|schema|validation/.test(messages)) return "invalid_response";
    return "unavailable";
}

function hasAnsweredField(symptom, field) {
    const value = field === "duration" || field === "severity"
        ? symptom?.[field]
        : symptom?.attributes?.[field];
    if (value === true || value === false) return true;
    if (typeof value === "number") return Number.isFinite(value);
    if (typeof value === "string") return value.trim().length > 0;
    return value !== null && value !== undefined;
}

export function correctPresentPerfectTranslation({ translation, patientText, symptoms }) {
    const value = cleanString(translation);
    const hasCurrentFinding = symptoms.some(({ present }) => present === true);
    const describesOngoingDuration = /\b(?:long time|bau time|ghana time|since|thi)\b/i.test(patientText);
    if (!hasCurrentFinding || !describesOngoingDuration) return value;
    return value.replace(/^I had\s+(.+?)\s+for\s+(a\s+)?long time\.?$/i,
        (_match, finding, article = "") => `I have had ${finding} for ${article}long time.`);
}

function getRetainedClarificationQuestion({ answerApplication, symptoms, conversation }) {
    const target = answerApplication?.target;
    if (!target?.symptomId || !target.field || answerApplication.answerAccepted ||
        answerApplication.targetDenied || !shouldClarifyUnresolvedAnswer({
            questionKey: target.questionKey,
            conversation,
            answerAccepted: false,
        })) return null;

    const symptom = symptoms.find(({ id }) => id === target.symptomId);
    if (!symptom || symptom.present === false || hasAnsweredField(symptom, target.field)) return null;
    const catalogEntry = getCatalogEntry(target.symptomId);
    const followUp = catalogEntry?.followUps?.find(({ field, required }) =>
        field === target.field && required !== false);
    if (!followUp?.question) return null;

    return {
        questionKey: target.questionKey,
        questionType: "symptom",
        symptomId: target.symptomId,
        symptomName: symptom.name || catalogEntry.displayName || target.symptomId,
        field: target.field,
        required: true,
        message: cleanString(followUp.question),
        blocking: true,
    };
}

function preserveOriginalDeterministicEvidence(symptoms, originalText, normalizedText) {
    return symptoms.map((symptom) => {
        if (symptom?.evidence?.extractionMethod !== "deterministic") return symptom;
        const evidence = createEvidence({
            symptomId: symptom.id,
            present: symptom.present,
            origin: "patient",
            extractionMethod: "deterministic",
            originalText,
            normalizedText,
            messageId: symptom.evidence.messageId,
            timestamp: symptom.evidence.timestamp,
            confidence: symptom.evidence.confidence,
        });
        return applyEvidenceState({ ...symptom, evidence: null, assertionHistory: [] }, evidence);
    });
}

function sanitizeExtractedClinicalFields(symptom) {
    const duration = validateFieldAnswer({ field: "duration", patientText: symptom.duration });
    const severity = validateFieldAnswer({ field: "severity", patientText: symptom.severity });
    const attributes = {};
    for (const [field, value] of Object.entries(symptom.attributes || {})) {
        const validation = validateFieldAnswer({ field, patientText: value });
        if (validation.valid) attributes[field] = validation.value;
    }
    return {
        ...symptom,
        duration: duration.valid ? duration.value : null,
        severity: severity.valid ? severity.value : null,
        attributes,
    };
}

function clarificationMessage(message, language, field = null) {
    if (!message) return message;
    if (field === "duration") {
        if (cleanString(language) === "Gujarati") {
            return `કેટલા કલાક, દિવસ, અઠવાડિયા કે મહિના થયા છે તે જણાવશો. ${message}`;
        }
        return `Please provide the duration in hours, days, weeks, or months. ${message}`;
    }
    if (cleanString(language) === "Gujarati") {
        return `માફ કરશો, જવાબ સ્પષ્ટ સમજાયો નહીં. ${message}`;
    }
    return `Sorry, I could not understand that answer. ${message}`;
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

// Address a question about the interview itself before repeating the clinical
// question. This fixed explanation does not offer a diagnosis or treatment.
function explainInterviewQuestion(patientText, question, language) {
    if (!question || !/\bwhy\s+(?:do|are|did)\s+you\s+ask(?:ing)?\b/i.test(cleanString(patientText))) return question;
    const explanation = cleanString(language).toLowerCase() === "gujarati"
        ? "આ માહિતી નર્સને તમારી તકલીફ સમજવામાં મદદ કરે છે."
        : "This helps the nurse understand your symptoms.";
    return `${explanation} ${question}`;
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

const LOCALIZED_QUESTIONS = {
    Gujarati: {
        "system:completion":
            "આભાર. જરૂરી માહિતી નોંધાઈ ગઈ છે. હવે નર્સ તમારી તપાસ કરશે.",

        "system:red_flag":
            "એક તાત્કાલિક સલામતી ચેતવણી મળી છે. કૃપા કરીને હમણાં જ નર્સ અથવા ડોક્ટર પાસે તપાસ કરાવો. આ નિદાન નથી.",

        "symptom:fever:duration":
            "તમને કેટલા સમયથી તાવ છે?",

        "symptom:fever:severity":
            "તાવ હળવો છે, મધ્યમ છે કે વધારે છે?",

        "symptom:cough:duration":
            "તમને કેટલા સમયથી ઉધરસ છે?",

        "symptom:cough:type":
            "તમને સૂકી ઉધરસ છે કે કફવાળી?",

        "symptom:cough:blood":
            "શું ઉધરસ કરતી વખતે કે કફમાં લોહી દેખાય છે?",

        "symptom:weakness:duration":
            "તમને કેટલા સમયથી નબળાઈ લાગે છે?",

        "symptom:weakness:severity":
            "નબળાઈ થોડી છે, મધ્યમ છે કે વધારે છે?",

        "symptom:weakness:walkingDifficulty":
            "શું તમે જાતે ઊભા રહીને સામાન્ય રીતે ચાલી શકો છો?",

        "symptom:breathingDifficulty:duration":
            "તમને કેટલા સમયથી શ્વાસ લેવામાં તકલીફ થાય છે?",

        "symptom:breathingDifficulty:severity":
            "શ્વાસની તકલીફ થોડી છે, મધ્યમ છે કે વધારે છે?",

        "symptom:breathingDifficulty:atRest":
            "શું બેઠા હોય કે આરામ કરતા હોય ત્યારે પણ શ્વાસ લેવામાં તકલીફ થાય છે?",

        "symptom:chestPain:duration":
            "તમને કેટલા સમયથી છાતીમાં દુખે છે?",

        "symptom:chestPain:severity":
            "છાતીમાં દુખાવો થોડો છે, મધ્યમ છે કે સખત છે?",

        "symptom:chestPain:radiation":
            "શું આ દુખાવો હાથ, પીઠ, ગળા કે જડબા સુધી જાય છે?",

        "symptom:vomiting:duration":
            "તમને કેટલા સમયથી ઉલટી થાય છે?",

        "symptom:vomiting:frequency":
            "તમને દિવસમાં અંદાજે કેટલી વાર ઉલટી થાય છે?",

        "symptom:vomiting:blood":
            "શું ઉલટીમાં લોહી દેખાય છે?",

        "symptom:diarrhea:duration":
            "તમને કેટલા સમયથી પાતળા કે પાણી જેવા ઝાડા થાય છે?",

        "symptom:diarrhea:frequency":
            "તમને દિવસમાં અંદાજે કેટલી વાર પાતળા ઝાડા થાય છે?",

        "symptom:diarrhea:blood":
            "શું ઝાડામાં લોહી દેખાય છે?",

        "symptom:headache:duration":
            "તમને કેટલા સમયથી માથું દુખે છે?",

        "symptom:headache:severity":
            "માથું થોડું દુખે છે, મધ્યમ દુખે છે કે સખત દુખે છે?",

        "symptom:headache:suddenOnset":
            "શું માથું અચાનક જ દુખવાનું શરૂ થયું હતું?",

        "symptom:dizziness:duration":
            "તમને કેટલા સમયથી ચક્કર આવે છે?",

        "symptom:dizziness:fainting":
            "શું તમે બેભાન થયા હતા કે બેભાન થવા જેવું લાગ્યું હતું?",

        "symptom:abdominalPain:duration":
            "તમને પેટમાં કેટલા સમયથી દુખે છે?",

        "symptom:abdominalPain:severity":
            "પેટમાં દુખાવો થોડો છે, મધ્યમ છે કે સખત છે?",

        "symptom:abdominalPain:location":
            "પેટમાં બરાબર કઈ જગ્યાએ દુખે છે—ઉપર, નીચે, ડાબી કે જમણી બાજુ?",

        "general:additionalSymptoms":
            "શું આ સિવાય તમને બીજી કોઈ તકલીફ છે?",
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
}, {
    providerGenerator = generateJsonWithProviders,
    translationCall = translateText,
} = {}) {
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
    const messageContext =
        getPatientMessageContext(
            normalizedConversation,
            cleanPatientMessage
        );
    const selectedLanguage =
        cleanString(language) ||
        cleanString(
            safePatient.language
        ) ||
        "English";
    const criticalInterruption = createImmediateCriticalInterruption({
        patient: safePatient, vitals: safeVitals, conversation: normalizedConversation,
        existingSymptoms: normalizedSymptoms, patientMessage: cleanPatientMessage, language: selectedLanguage,
    });
    if (criticalInterruption) return criticalInterruption;
    if (!cleanPatientMessage) {
        throw new Error(
            "A patient message is required to generate a conversation turn."
        );
    }
    let patientTranslation;
    try {
        patientTranslation = await translationCall({
            text: cleanPatientMessage,
            sourceLanguage: selectedLanguage,
            targetLanguage: "en",
        });
    } catch {
        patientTranslation = { success: false, originalText: cleanPatientMessage,
            translatedText: null, provider: "google-translate",
            failureCategory: "provider_error", latencyMs: 0 };
    }
    const patientTranslationMetadata = safeTranslationMetadata(patientTranslation);
    const echoAnalysis = analyzeQuestionEcho({
        patientMessage: cleanPatientMessage,
        conversation: normalizedConversation,
    });
    const clinicalPatientText = echoAnalysis.residualText;
    if (echoAnalysis.echoOnly) {
        return createConversationFallback({
            patient: safePatient,
            vitals: safeVitals,
            conversation: normalizedConversation,
            existingSymptoms: normalizedSymptoms,
            patientMessage: cleanPatientMessage,
            language: selectedLanguage,
        });
    }
    const activeTarget = getPreviousQuestionTarget(normalizedConversation);
    let priorContextualDiagnostics = null;
    if (activeTarget?.field) {
        const activeQuestion = [...normalizedConversation].reverse().find(
            ({ role, questionKey }) => role === "assistant" && questionKey === activeTarget.questionKey
        );
        const catalogEntry = activeTarget.symptomId ? getCatalogEntry(activeTarget.symptomId) : null;
        const contextualInput = {
            questionKey: activeTarget.questionKey,
            questionType: activeTarget.field,
            symptomId: activeTarget.symptomId,
            symptomName: catalogEntry?.displayName || activeTarget.symptomId || null,
            patientLanguage: selectedLanguage,
            assistantQuestion: activeQuestion?.content || "",
            rawAnswer: clinicalPatientText,
            translatedPatientAnswer: patientTranslation.success && patientTranslation.translationTrusted
                ? patientTranslation.translatedText
                : null,
            translationTrusted: patientTranslation.translationTrusted === true,
        };
        const contextualDiagnostics = {
            interpretationSource: "unknown",
            providerAttempted: false,
            providerSucceeded: false,
            providerFailureCategory: null,
            provider: null,
            model: null,
            patientTranslation: {
                ...patientTranslationMetadata,
                sourceLanguage: patientTranslation.sourceLanguage,
                targetLanguage: patientTranslation.targetLanguage,
                detectedLanguage: patientTranslation.detectedLanguage,
            },
        };
        const contextual = await interpretContextualAnswerWithProvider(contextualInput, async (classificationPrompt) => {
            contextualDiagnostics.providerAttempted = true;
            try {
                const classified = await providerGenerator({
                    prompt: classificationPrompt,
                    maxTokens: 80,
                    ollamaTimeoutMs: getConfiguredTimeout(),
                    validateResult: ({ text }) => {
                        const parsed = parseModelResponse(text);
                        if (!validateContextualProviderResult(parsed, contextualInput).recognized) {
                            throw new Error("Contextual provider output failed structural validation.");
                        }
                    },
                });
                contextualDiagnostics.providerSucceeded = true;
                contextualDiagnostics.provider = classified.provider || null;
                contextualDiagnostics.model = classified.model || null;
                return classified.text;
            } catch (error) {
                contextualDiagnostics.providerFailureCategory = safeProviderFailureCategory(error);
                throw error;
            }
        }, { providerFirst: true });
        contextualDiagnostics.interpretationSource = contextual.recognized
            ? contextual.interpretationType
            : contextualDiagnostics.providerAttempted ? "fallback" : "unknown";
        priorContextualDiagnostics = contextualDiagnostics;
        if (contextual.recognized) {
            if (activeTarget.questionKey !== "general:additionalSymptoms" || contextual.value === false) {
                return createConversationFallback({
                    patient: safePatient, vitals: safeVitals, conversation: normalizedConversation,
                    existingSymptoms: normalizedSymptoms, patientMessage: cleanPatientMessage,
                    language: selectedLanguage, contextualAnswer: contextual,
                    contextualDiagnostics,
                });
            }
        }
        // An unrecognized answer may contain a new symptom or a correction.
        // Give the full conversation interpreter a chance to extract it instead
        // of immediately discarding the provider and falling back to keywords.
        // The normal validation and deterministic safety checks still apply.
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
                clinicalPatientText,
            language:
                selectedLanguage,
        });
    let rawModelResponse =
        "";
    let modelSource =
        "";
    let modelName =
        "";
    let validatedResponse;
    try {
        const providerResult =
            await providerGenerator({
                prompt,
                maxTokens: 250,
                ollamaTimeoutMs:
                    getConfiguredTimeout(),
                validateResult:
                    ({ text }) =>
                        validateConversationResponse(
                            parseModelResponse(
                                text
                            )
                        ),
            });
        rawModelResponse =
            providerResult.text;
        modelSource =
            providerResult.provider;
        modelName =
            providerResult.model;
        validatedResponse = validateConversationResponse(parseModelResponse(rawModelResponse));
    } catch (providerError) {
            console.warn(
                "Conversation AI providers failed. Using deterministic fallback:",
                providerError.message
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
                    contextualDiagnostics: priorContextualDiagnostics,
                });
            return {
                ...fallback,
                metadata: {
                    ...fallback.metadata,
                    processingTimeMs:
                        Date.now() -
                        startedAt,
                    providerErrors:
                        providerError
                            .providerErrors ||
                        {},
                },
            };
    }
    const modelSymptoms =
        validatedResponse.symptoms.map((symptom) =>
            applyEvidenceState(
                { ...sanitizeExtractedClinicalFields(symptom), source: "model" },
                createEvidence({
                    symptomId: symptom.id,
                    present: symptom.present,
                    origin: "patient",
                    extractionMethod: "model",
                    originalText: cleanPatientMessage,
                    messageId: messageContext.messageId,
                    timestamp: messageContext.timestamp,
                    confidence: symptom.confidence,
                })
            )
        );
    const extractedSymptoms = preserveOriginalDeterministicEvidence(
        augmentWithDeterministicSymptoms({
            patientMessage:
                clinicalPatientText,

            symptoms: modelSymptoms,
            messageId: messageContext.messageId,
            timestamp: messageContext.timestamp,
        }),
        cleanPatientMessage,
        clinicalPatientText
    );

    let mergedSymptoms =
        mergeSymptoms(
            normalizedSymptoms,
            extractedSymptoms
        );
    const answerApplication =
        applyAnswerToPreviousQuestion({
            symptoms:
                mergedSymptoms,
            conversation:
                normalizedConversation,
            answeredInformation:
                validatedResponse
                    .answeredInformation,
            patientText:
                clinicalPatientText,
        });
    mergedSymptoms = answerApplication.symptoms;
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
            conversation:
                normalizedConversation,
            additionalSymptomsAnswer:
                answerApplication.additionalSymptomsAnswer,
        });
    const retainedQuestion = getRetainedClarificationQuestion({
        answerApplication,
        symptoms: mergedSymptoms,
        conversation: normalizedConversation,
    });
    let nextQuestion =
        null;
    if (
        !redFlagResult
            .interruptConversation &&
        !completionResult
            .conversationComplete
    ) {
        nextQuestion = retainedQuestion ||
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
            .conversationComplete;
    let assistantMessage =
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

    const shouldClarify = Boolean(retainedQuestion);
    if (shouldClarify) {
        finalAssistantMessage = clarificationMessage(
            finalAssistantMessage, preferredLanguage, retainedQuestion.field
        );
        assistantMessage = clarificationMessage(
            assistantMessage, "English", retainedQuestion.field
        );
    }

    if (!redFlagResult.interruptConversation && !conversationComplete && nextQuestion) {
        finalAssistantMessage = explainInterviewQuestion(cleanPatientMessage, finalAssistantMessage, preferredLanguage);
        assistantMessage = explainInterviewQuestion(cleanPatientMessage, assistantMessage, "English");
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
            correctPresentPerfectTranslation({
                translation: validatedResponse.patientReplyEnglish,
                patientText: cleanPatientMessage,
                symptoms: mergedSymptoms,
            }),
        symptoms:
            mergedSymptoms,
        answeredInformation:
            answerApplication.answerAccepted
                ? [{
                    symptomId: answerApplication.target.symptomId,
                    field: answerApplication.target.field,
                    value: answerApplication.acceptedValue,
                }]
                : [],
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
            patientTranslation: {
                ...patientTranslationMetadata,
                sourceLanguage: patientTranslation.sourceLanguage,
                targetLanguage: patientTranslation.targetLanguage,
                detectedLanguage: patientTranslation.detectedLanguage,
            },
        },
    };
}

function interpreterQuestionTarget(questionKey) {
    if (questionKey === "general:additionalSymptoms") {
        return { symptomId: null, field: "additionalSymptoms" };
    }
    const parts = cleanString(questionKey).split(":");
    if (parts.length < 3 || parts[0] !== "symptom") return null;
    return { symptomId: parts[1], field: parts.slice(2).join(":") };
}

function assertInterpreterTurnConsistency(interpretation, existingSymptoms) {
    for (const assertion of interpretation.symptomAssertions) {
        if (!["present", "denied"].includes(assertion.status)) {
            const error = new Error("Uncertain interpreter assertions cannot enter clinical symptom state.");
            error.code = "INTERPRETER_NON_CLINICAL_ASSERTION";
            throw error;
        }
    }
    const answer = interpretation.questionAnswer;
    if (!answer) return;
    const target = interpreterQuestionTarget(answer.questionKey);
    if (!target || !target.symptomId) return;
    const assertion = interpretation.symptomAssertions.find(
        ({ symptomId }) => symptomId === target.symptomId
    );
    if (!assertion) {
        const exists = existingSymptoms.some(({ id }) => id === target.symptomId);
        if (!exists) {
            const error = new Error("The interpreter answered a question for a missing symptom.");
            error.code = "INTERPRETER_ANSWER_TARGET_MISSING";
            throw error;
        }
        return;
    }
    const assertedValue = target.field === "duration"
        ? assertion.duration
        : target.field === "severity"
            ? assertion.severity
            : assertion.attributes?.[target.field];
    if (assertedValue !== null && assertedValue !== undefined &&
        !Object.is(assertedValue, answer.value)) {
        const error = new Error("The interpreter answer conflicts with its symptom assertion.");
        error.code = "INTERPRETER_ANSWER_ASSERTION_CONFLICT";
        throw error;
    }
}

function interpreterAcknowledgement(interactionType, language) {
    if (cleanString(language).toLowerCase() !== "gujarati") {
        return interactionType === "patient_question"
            ? "Your question has been noted."
            : "Understood.";
    }
    return ({
        answer: "સમજાયું.",
        new_information: "સમજાયું, માહિતી નોંધાઈ છે.",
        correction: "ઠીક છે, સુધારો નોંધ્યો છે.",
        denial: "સમજાયું, આ તકલીફ નથી.",
        patient_question: "તમારો પ્રશ્ન સમજાયો છે.",
        confusion: "કોઈ વાંધો નહીં.",
        question_echo: "હા, આ જ માહિતી વિશે પૂછું છું.",
        refusal: "ઠીક છે.",
        unknown: "સમજાયું.",
    })[interactionType] || "સમજાયું.";
}

function joinAssistantParts(...parts) {
    return parts.map(cleanString).filter(Boolean).join(" ");
}

function exactHistoricalQuestionEcho(patientMessage, conversation) {
    const normalized = normalizeClinicalText(patientMessage);
    if (!normalized) return null;
    for (let index = conversation.length - 1; index >= 0; index -= 1) {
        const message = conversation[index];
        if (message.role === "assistant" && message.questionKey &&
            normalizeClinicalText(message.content) === normalized) return message;
    }
    return null;
}

function deterministicHistoricalEchoTurn({
    vitals, conversation, symptoms, patientMessage, language, startedAt,
}) {
    const currentQuestion = [...conversation].reverse().find(
        ({ role, questionKey }) => role === "assistant" && questionKey
    ) || null;
    const redFlagResult = evaluateRedFlags({ symptoms, vitals });
    const completionResult = evaluateConversationCompletion({ symptoms, conversation });
    const conversationComplete = redFlagResult.interruptConversation ||
        completionResult.conversationComplete;
    let assistantMessageEnglish;
    let assistantMessage;
    if (conversationComplete) {
        assistantMessageEnglish = createAssistantMessage({
            redFlagResult,
            completionResult: { ...completionResult, conversationComplete },
            nextQuestion: null,
        });
        assistantMessage = getDeterministicLocalizedQuestion({
            questionKey: redFlagResult.interruptConversation ? "system:red_flag" : "system:completion",
            language,
            englishMessage: assistantMessageEnglish,
        }) || assistantMessageEnglish;
    } else {
        const localizedQuestion = getDeterministicLocalizedQuestion({
            questionKey: currentQuestion?.questionKey,
            language,
            englishMessage: currentQuestion?.content,
        }) || currentQuestion?.content || "";
        assistantMessage = joinAssistantParts(
            v3Acknowledgement("clarify_answer", language, { type: "clarification_needed" }),
            localizedQuestion
        );
        assistantMessageEnglish = joinAssistantParts(
            v3Acknowledgement("clarify_answer", "English", { type: "clarification_needed" }),
            currentQuestion?.content
        );
    }
    return {
        detectedLanguage: language,
        responseLanguage: language,
        assistantMessage,
        assistantMessageEnglish,
        questionKey: conversationComplete ? null : currentQuestion?.questionKey ?? null,
        questionType: conversationComplete ? null : currentQuestion?.questionType ??
            currentQuestion?.questionKey?.split(":").at(-1) ?? null,
        patientReplyEnglish: patientMessage,
        symptoms,
        answeredInformation: [],
        conversationComplete,
        completion: { ...completionResult, conversationComplete },
        redFlags: redFlagResult,
        requiresNurseReview: redFlagResult.hasRedFlag,
        unmappedFindings: [],
        metadata: {
            model: null,
            processingTimeMs: Date.now() - startedAt,
            source: "deterministic-historical-echo-development",
            provider: "deterministic",
            schemaVersion: 3,
            fallbackUsed: true,
            language,
            detectedLanguage: language,
            responseLanguage: language,
        },
    };
}

function deriveV3DialogueAction(interpretation, acceptedAnswer) {
    if (interpretation.patientQuestion) return "answer_patient_question";
    if (interpretation.corrections.length) return "confirm_correction";
    if (interpretation.needsClarification && !acceptedAnswer) return "clarify_answer";
    if (acceptedAnswer || interpretation.symptomAssertions.length) return "acknowledge_and_continue";
    return "ask_relevant_followup";
}

function v3Acknowledgement(action, language, intent) {
    const gujarati = cleanString(language).toLowerCase() === "gujarati";
    if (action === "answer_patient_question") {
        return gujarati
            ? "આ માહિતીથી નર્સને તમારી તકલીફ સારી રીતે સમજવામાં મદદ મળશે."
            : "This information helps the nurse understand your concern accurately.";
    }
    const type = intent?.type;
    if (gujarati) return ({
        answer_received: "સમજાયું, જવાબ નોંધાયો છે.",
        information_noted: "સમજાયું, માહિતી નોંધાઈ છે.",
        correction_noted: "ઠીક છે, સુધારો નોંધાયો છે.",
        clarification_needed: "માફ કરશો, થોડું વધુ સ્પષ્ટ રીતે જણાવશો.",
        patient_question_noted: "તમારો પ્રશ્ન સમજાયો છે.",
        neutral: "સમજાયું.",
    })[type] || "સમજાયું.";
    return ({
        answer_received: "Understood, the answer is recorded.",
        information_noted: "Understood, the information is recorded.",
        correction_noted: "Understood, the correction is recorded.",
        clarification_needed: "Please clarify that information.",
        patient_question_noted: "Your question is noted.",
        neutral: "Understood.",
    })[type] || "Understood.";
}

function convertInterpreterAssertions({ interpretation, messageContext }) {
    return interpretation.symptomAssertions.map((assertion) =>
        applyEvidenceState({
            id: assertion.symptomId,
            present: assertion.status === "present",
            duration: assertion.duration,
            severity: assertion.severity,
            confidence: interpretation.confidence,
            attributes: isObject(assertion.attributes) ? { ...assertion.attributes } : {},
            source: `conversational-interpreter-v${interpretation.schemaVersion}`,
        }, createEvidence({
            symptomId: assertion.symptomId,
            present: assertion.status === "present",
            origin: "patient",
            extractionMethod: "model",
            originalText: assertion.evidenceText,
            messageId: messageContext.messageId,
            timestamp: messageContext.timestamp,
            confidence: interpretation.confidence,
        }))
    );
}

function criticalRedFlagProjection(safety) {
    const flags = safety.rules.map((rule) => ({
        code: rule.id, level: "critical", title: rule.title, reason: rule.reason,
        symptomId: null, vital: rule.evidence?.type === "vital-sign" ? rule.evidence : null,
        observedValue: rule.observedValue, unit: rule.unit, threshold: rule.threshold,
    }));
    return { hasRedFlag: true, highestLevel: "critical", interruptConversation: true,
        requiresImmediateReview: true, flags, primaryFlag: flags[0] || null };
}

export function createImmediateCriticalInterruption({
    patient = {}, vitals = {}, conversation = [], existingSymptoms = [], patientMessage = "", language = "English",
} = {}) {
    const normalizedConversation = normalizeConversation(conversation);
    const normalizedSymptoms = normalizeExistingSymptoms(existingSymptoms);
    const cleanPatientMessage = cleanString(patientMessage);
    const messageContext = getPatientMessageContext(normalizedConversation, cleanPatientMessage);
    const extractedSymptoms = preserveOriginalDeterministicEvidence(
        augmentWithDeterministicSymptoms({ patientMessage: cleanPatientMessage, symptoms: [],
            messageId: messageContext.messageId, timestamp: messageContext.timestamp }),
        cleanPatientMessage, cleanPatientMessage
    );
    const symptoms = mergeSymptoms(normalizedSymptoms, extractedSymptoms);
    const safety = evaluateImmediateCriticalSafety({ vitals, symptoms });
    if (!safety.active) return null;
    const selectedLanguage = cleanString(language) || cleanString(patient?.language) || "English";
    const primary = safety.primaryRule;
    const english = `Emergency safety trigger detected: ${primary.id} — ${primary.reason} Immediate assessment by a qualified healthcare professional is required. This is not a diagnosis.`;
    const gujarati = `તાત્કાલિક સલામતી ચેતવણી મળી છે: ${primary.id} — ${primary.reason} કૃપા કરીને લાયક આરોગ્યકર્મી પાસે તરત તપાસ કરાવો. આ નિદાન નથી.`;
    return {
        detectedLanguage: selectedLanguage, responseLanguage: selectedLanguage,
        assistantMessage: selectedLanguage.toLowerCase() === "gujarati" ? gujarati : english,
        assistantMessageEnglish: english, questionKey: null, questionType: null,
        patientReplyEnglish: cleanPatientMessage, symptoms, answeredInformation: [],
        conversationComplete: false, safetyInterrupted: true,
        interruptionReason: "critical_safety_trigger", safety,
        completion: { conversationComplete: false, safetyInterrupted: true },
        redFlags: criticalRedFlagProjection(safety), requiresNurseReview: true, unmappedFindings: [],
        metadata: { model: null, processingTimeMs: 0, source: "deterministic-critical-interruption",
            provider: "deterministic", schemaVersion: null, fallbackUsed: false, language: selectedLanguage,
            detectedLanguage: selectedLanguage, responseLanguage: selectedLanguage },
    };
}

function patientEvidenceClauses(patientMessage) {
    return cleanString(patientMessage)
        .split(/(?:[.!?।…]+|\s+(?:અને|પણ|પરંતુ|and|but)\s+)/iu)
        .map((clause) => clause.trim())
        .filter(Boolean);
}

function validateV3InlineDuration(patientText) {
    const validated = validateFieldAnswer({ field: "duration", patientText });
    if (validated.valid) return validated;
    return /(?:^|\s)કાલથી(?:\s|$)/u.test(normalizeClinicalText(patientText))
        ? { valid: true, value: "since yesterday" }
        : validated;
}

function preserveGroundedInlineDurations(interpretation, patientMessage) {
    if (interpretation.schemaVersion !== 3) return interpretation;
    const clauses = patientEvidenceClauses(patientMessage);
    const assertions = interpretation.symptomAssertions.map((assertion) => {
        if (assertion.status !== "present" || assertion.duration) return assertion;
        const normalizedEvidence = normalizeClinicalText(assertion.evidenceText);
        const clause = clauses.find((candidate) => {
            const normalizedClause = normalizeClinicalText(candidate);
            return normalizedEvidence &&
                (normalizedClause.includes(normalizedEvidence) || normalizedEvidence.includes(normalizedClause));
        });
        if (!clause) return assertion;
        const duration = validateV3InlineDuration(clause);
        if (!duration.valid) return assertion;
        return { ...assertion, duration: duration.value, evidenceText: clause };
    });
    return { ...interpretation, symptomAssertions: assertions };
}

export async function generateDevelopmentInterpreterTurn(input, {
    interpreterCall = runValidatedConversationInterpreter,
    fallbackGenerator = generateConversationTurn,
    timeoutMs = 10000,
    provider = "groq",
    translationCall = translateText,
} = {}) {
    try {
        const startedAt = Date.now();
        const safePatient = isObject(input.patient) ? input.patient : {};
        const safeVitals = isObject(input.vitals) ? input.vitals : {};
        const normalizedConversation = normalizeConversation(input.conversation);
        const normalizedSymptoms = normalizeExistingSymptoms(input.existingSymptoms);
        const cleanPatientMessage = cleanString(input.patientMessage);
        const selectedLanguage = cleanString(input.language) ||
            cleanString(safePatient.language) || "English";
        const messageContext = getPatientMessageContext(
            normalizedConversation,
            cleanPatientMessage
        );
        const criticalInterruption = createImmediateCriticalInterruption({
            patient: safePatient,
            vitals: safeVitals,
            conversation: normalizedConversation,
            existingSymptoms: normalizedSymptoms,
            patientMessage: cleanPatientMessage,
            language: selectedLanguage,
        });
        if (criticalInterruption) return criticalInterruption;
        const historicalEcho = exactHistoricalQuestionEcho(cleanPatientMessage, normalizedConversation);
        if (historicalEcho) {
            return deterministicHistoricalEchoTurn({
                vitals: safeVitals,
                conversation: normalizedConversation,
                symptoms: normalizedSymptoms,
                patientMessage: cleanPatientMessage,
                language: selectedLanguage,
                startedAt,
            });
        }
        let patientTranslation;
        try {
            patientTranslation = await translationCall({ text: cleanPatientMessage,
                sourceLanguage: selectedLanguage, targetLanguage: "en" });
        } catch {
            patientTranslation = { success: false, originalText: cleanPatientMessage,
                translatedText: null, provider: "google-translate",
                failureCategory: "provider_error", latencyMs: 0 };
        }
        const patientTranslationMetadata = safeTranslationMetadata(patientTranslation);
        const answerTarget = getPreviousQuestionTarget(normalizedConversation);
        const answerValidation = answerTarget?.field
            ? validateFieldAnswer({ field: answerTarget.field, patientText: cleanPatientMessage })
            : answerTarget?.questionKey === "general:additionalSymptoms"
                ? validateFieldAnswer({ field: "blood", patientText: cleanPatientMessage })
                : { valid: false, value: null };
        const deterministicAnswer = answerValidation.valid ? {
            questionKey: answerTarget.questionKey,
            symptomId: answerTarget.symptomId,
            field: answerTarget.field || "additionalSymptoms",
            value: answerValidation.value,
            evidenceText: cleanPatientMessage,
        } : null;
        const candidateQuestions = getCandidateQuestions({
            patient: safePatient, vitals: safeVitals, symptoms: normalizedSymptoms,
            conversation: normalizedConversation, patientMessage: cleanPatientMessage,
        });
        const interpreterResult = await interpreterCall({
            input: {
                ...input,
                conversation: normalizedConversation,
                existingSymptoms: normalizedSymptoms,
                patientMessage: cleanPatientMessage,
                translatedPatientMessage: patientTranslation.success && patientTranslation.translationTrusted
                    ? patientTranslation.translatedText
                    : null,
                translationTrusted: patientTranslation.translationTrusted === true,
                deterministicAnswer,
                candidateQuestions,
            },
            timeoutMs,
            provider,
            schemaVersion: 3,
        });
        const interpretation = preserveGroundedInlineDurations(
            interpreterResult.interpretation,
            cleanPatientMessage
        );
        if (interpretation.schemaVersion !== 3) {
            assertInterpreterTurnConsistency(interpretation, normalizedSymptoms);
        }

        const convertedAssertions = convertInterpreterAssertions({
            interpretation,
            messageContext,
        });
        let mergedSymptoms = mergeSymptoms(normalizedSymptoms, convertedAssertions);
        let contextualAnswerApplication = {
            answerAccepted: false,
            target: answerTarget,
            targetDenied: false,
        };
        const answer = interpretation.schemaVersion === 3 && deterministicAnswer
            ? {
                questionKey: deterministicAnswer.questionKey,
                answerType: deterministicAnswer.field,
                value: deterministicAnswer.value,
                evidenceText: deterministicAnswer.evidenceText,
            }
            : interpretation.questionAnswer;
        let answeredInformation = [];
        if (answer) {
            const target = interpreterQuestionTarget(answer.questionKey);
            if (target?.symptomId) {
                const answerApplication = applyAnswerToPreviousQuestion({
                    symptoms: mergedSymptoms,
                    conversation: normalizedConversation,
                    answeredInformation: [{
                        symptomId: target.symptomId,
                        field: target.field,
                        value: answer.value,
                    }],
                    patientText: answer.evidenceText,
                });
                contextualAnswerApplication = answerApplication;
                if (!answerApplication.answerAccepted) {
                    const error = new Error("The validated interpreter answer could not be applied atomically.");
                    error.code = "INTERPRETER_ANSWER_APPLICATION_FAILED";
                    throw error;
                }
                mergedSymptoms = answerApplication.symptoms;
                answeredInformation = [{
                    symptomId: target.symptomId,
                    field: target.field,
                    value: answerApplication.acceptedValue,
                }];
            } else if (answer.questionKey === "general:additionalSymptoms") {
                contextualAnswerApplication = {
                    answerAccepted: true,
                    acceptedValue: answer.value,
                    additionalSymptomsAnswer: answer.value,
                    target: {
                        questionKey: answer.questionKey,
                        symptomId: null,
                        field: "additionalSymptoms",
                    },
                };
                answeredInformation = [{
                    symptomId: null,
                    field: "additionalSymptoms",
                    value: answer.value,
                }];
            }
        }

        const redFlagResult = evaluateRedFlags({ symptoms: mergedSymptoms, vitals: safeVitals });
        const completionResult = evaluateConversationCompletion({
            symptoms: mergedSymptoms,
            conversation: normalizedConversation,
            additionalSymptomsAnswer: contextualAnswerApplication.additionalSymptomsAnswer,
        });
        const retainedQuestion = getRetainedClarificationQuestion({
            answerApplication: contextualAnswerApplication,
            symptoms: mergedSymptoms,
            conversation: normalizedConversation,
        });
        let nextQuestion = null;
        if (!redFlagResult.interruptConversation && !completionResult.conversationComplete) {
            const nextAssessment = {
                patient: safePatient,
                vitals: safeVitals,
                symptoms: mergedSymptoms,
                conversation: normalizedConversation,
                patientMessage: cleanPatientMessage,
            };
            if (retainedQuestion) {
                nextQuestion = retainedQuestion;
            } else {
                const recomputedCandidates = getCandidateQuestions(nextAssessment);
                nextQuestion = interpretation.schemaVersion === 3
                    ? recomputedCandidates.find(({ questionKey }) =>
                        questionKey === interpretation.suggestedQuestionKey) || getNextQuestion(nextAssessment)
                    : getNextQuestion(nextAssessment);
            }
        }
        const conversationComplete = redFlagResult.interruptConversation ||
            completionResult.conversationComplete;
        const deterministicEnglish = createAssistantMessage({
            redFlagResult,
            completionResult: { ...completionResult, conversationComplete },
            nextQuestion,
        });
        let assistantMessage;
        let assistantMessageEnglish;
        if (redFlagResult.interruptConversation || completionResult.conversationComplete) {
            const systemKey = redFlagResult.interruptConversation
                ? "system:red_flag"
                : "system:completion";
            assistantMessage = getDeterministicLocalizedQuestion({
                questionKey: systemKey,
                language: selectedLanguage,
                englishMessage: deterministicEnglish,
            }) || deterministicEnglish;
            assistantMessageEnglish = deterministicEnglish;
        } else {
            const localizedQuestion = getDeterministicLocalizedQuestion({
                questionKey: nextQuestion?.questionKey,
                language: selectedLanguage,
                englishMessage: nextQuestion?.message,
            }) || nextQuestion?.message || "";
            const effectiveAction = interpretation.schemaVersion === 3
                ? deriveV3DialogueAction(interpretation, answer)
                : null;
            if (retainedQuestion) {
                assistantMessage = clarificationMessage(
                    localizedQuestion, selectedLanguage, retainedQuestion.field
                );
                assistantMessageEnglish = clarificationMessage(
                    nextQuestion?.message, "English", retainedQuestion.field
                );
            } else {
                assistantMessage = joinAssistantParts(
                    interpretation.schemaVersion === 3
                        ? v3Acknowledgement(effectiveAction, selectedLanguage, interpretation.acknowledgementIntent)
                        : interpreterAcknowledgement(interpretation.interactionType, selectedLanguage),
                    localizedQuestion
                );
                assistantMessageEnglish = joinAssistantParts(
                    interpretation.schemaVersion === 3
                        ? v3Acknowledgement(effectiveAction, "English", interpretation.acknowledgementIntent)
                        : interpreterAcknowledgement(interpretation.interactionType, "English"),
                    nextQuestion?.message
                );
            }
        }
        return {
            detectedLanguage: interpretation.detectedLanguage,
            responseLanguage: selectedLanguage,
            assistantMessage,
            assistantMessageEnglish,
            questionKey: conversationComplete ? null : nextQuestion?.questionKey ?? null,
            questionType: conversationComplete ? null : nextQuestion?.questionType ?? null,
            patientReplyEnglish: interpretation.englishMeaning,
            symptoms: mergedSymptoms,
            answeredInformation,
            conversationComplete,
            completion: { ...completionResult, conversationComplete },
            redFlags: redFlagResult,
            requiresNurseReview: redFlagResult.hasRedFlag,
            unmappedFindings: interpretation.unmappedFindings.map((finding) => ({
                ...finding,
                reviewOnly: true,
                triageEligible: false,
                source: `conversational-interpreter-v${interpretation.schemaVersion}`,
            })),
            metadata: {
                model: interpreterResult.model || null,
                processingTimeMs: Date.now() - startedAt,
                source: `conversational-interpreter-v${interpretation.schemaVersion}-development`,
                provider: interpreterResult.provider || provider,
                schemaVersion: interpretation.schemaVersion,
                fallbackUsed: false,
                language: selectedLanguage,
                detectedLanguage: interpretation.detectedLanguage,
                responseLanguage: selectedLanguage,
                patientTranslation: {
                    ...patientTranslationMetadata,
                    sourceLanguage: patientTranslation.sourceLanguage,
                    targetLanguage: patientTranslation.targetLanguage,
                    detectedLanguage: patientTranslation.detectedLanguage,
                },
            },
        };
    } catch {
        return provider === "ollama"
            ? createConversationFallback(input)
            : fallbackGenerator(input);
    }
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
    contextualAnswer = null,
    contextualDiagnostics = null,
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
    const messageContext =
        getPatientMessageContext(
            normalizedConversation,
            cleanString(patientMessage)
        );
    const criticalInterruption = createImmediateCriticalInterruption({
        patient: safePatient,
        vitals: safeVitals,
        conversation: normalizedConversation,
        existingSymptoms,
        patientMessage,
        language,
    });
    if (criticalInterruption) return criticalInterruption;
    const echoAnalysis = analyzeQuestionEcho({
        patientMessage,
        conversation: normalizedConversation,
    });
    const clinicalPatientText = echoAnalysis.residualText;
    let normalizedSymptoms =
        mergeSymptoms(
            normalizeExistingSymptoms(
                existingSymptoms
            ),
            echoAnalysis.echoOnly ? [] : preserveOriginalDeterministicEvidence(
              augmentWithDeterministicSymptoms({
                patientMessage: clinicalPatientText,
                symptoms: [],
                messageId: messageContext.messageId,
                timestamp: messageContext.timestamp,
              }),
              cleanString(patientMessage),
              clinicalPatientText
            )
        );
    const answerApplication = applyAnswerToPreviousQuestion({
        symptoms: normalizedSymptoms,
        conversation: normalizedConversation,
        answeredInformation: contextualAnswer?.recognized ? [{
            symptomId: getPreviousQuestionTarget(normalizedConversation)?.symptomId,
            field: getPreviousQuestionTarget(normalizedConversation)?.field,
            value: contextualAnswer.value,
        }] : [],
        patientText: clinicalPatientText,
        echoOnly: echoAnalysis.echoOnly,
    });
    normalizedSymptoms = answerApplication.symptoms;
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
            conversation:
                normalizedConversation,
            additionalSymptomsAnswer:
                answerApplication.additionalSymptomsAnswer,
        });
    const retainedQuestion = getRetainedClarificationQuestion({
        answerApplication,
        symptoms: normalizedSymptoms,
        conversation: normalizedConversation,
    });
    let nextQuestion =
        null;
    if (
        !redFlagResult
            .interruptConversation &&
        !completionResult
            .conversationComplete
    ) {
        nextQuestion = retainedQuestion ||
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
            .conversationComplete;
    let assistantMessage =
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

    const shouldClarify = Boolean(retainedQuestion || (nextQuestion && echoAnalysis.echoOnly));
    if (shouldClarify) {
        finalAssistantMessage = clarificationMessage(
            finalAssistantMessage, selectedLanguage, retainedQuestion?.field
        );
        assistantMessage = clarificationMessage(
            assistantMessage, "English", retainedQuestion?.field
        );
    }

    if (!redFlagResult.interruptConversation && !conversationComplete && nextQuestion) {
        finalAssistantMessage = explainInterviewQuestion(patientMessage, finalAssistantMessage, selectedLanguage);
        assistantMessage = explainInterviewQuestion(patientMessage, assistantMessage, "English");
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
            answerApplication.answerAccepted
                ? [{
                    symptomId: answerApplication.target.symptomId,
                    field: answerApplication.target.field,
                    value: answerApplication.acceptedValue,
                }]
                : [],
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
            contextualInterpretation: contextualDiagnostics || {
                interpretationSource: contextualAnswer?.interpretationType ||
                    (answerApplication.answerAccepted ? "deterministic" : "unknown"),
                providerAttempted: false,
                providerSucceeded: false,
                providerFailureCategory: null,
                provider: null,
                model: null,
            },
        },
    };
}
