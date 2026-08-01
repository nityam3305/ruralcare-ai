import { sendConversationTurn } from "../services/conversationApi";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
} 
from "react";

import {
  useLocation,
  useNavigate,
} 
from "react-router-dom";

import {
    AlertTriangle,
    ArrowLeft,
    ArrowRight,
    Bot,
    Check,
    CircleAlert,
    HeartPulse,
    Languages,
    LoaderCircle,
    Mic,
    MicOff,
    Plus,
    RotateCcw,
    Send,
    ShieldAlert,
    Sparkles,
    Stethoscope,
    Trash2,
    UserRound,
    Volume2,
    X,
}
from "lucide-react";

const SPEECH_LANGUAGE_CODES = {
    Gujarati: "gu-IN",
    Hindi: "hi-IN",
    English: "en-IN",
    Marathi: "mr-IN",
    Bengali: "bn-IN",
    Tamil: "ta-IN",
    Telugu: "te-IN",
    Kannada: "kn-IN",
};

const STARTING_MESSAGES = {
    Gujarati: {
        originalText:
            "નમસ્તે. આરોગ્યકર્મીને તમારી તકલીફ સમજવામાં મદદ કરવા માટે હું થોડા પ્રશ્નો પૂછીશ. આ કોઈ નિદાન નથી. આજે તમને શું તકલીફ છે?",

        translatedText:
            "Namaste. I will ask a few questions to help the healthcare worker understand your symptoms. This is not a diagnosis. What is troubling you today?",
    },

    Hindi: {
        originalText:
            "नमस्ते। स्वास्थ्यकर्मी को आपकी परेशानी समझने में सहायता करने के लिए मैं कुछ प्रश्न पूछूँगा। यह कोई निदान नहीं है। आज आपको क्या परेशानी है?",

        translatedText:
            "Namaste. I will ask a few questions to help the healthcare worker understand your symptoms. This is not a diagnosis. What is troubling you today?",
    },

    English: {
        originalText:
            "Namaste. I will ask a few questions to help the healthcare worker understand your symptoms. This is not a diagnosis. What is troubling you today?",

        translatedText:
            "Namaste. I will ask a few questions to help the healthcare worker understand your symptoms. This is not a diagnosis. What is troubling you today?",
    },
};

const SYMPTOM_NAMES = {
    fever: "Fever",
    cough: "Cough",
    weakness: "Weakness",
    breathing_difficulty: "Breathing Difficulty",
    chest_pain: "Chest Pain",
    headache: "Headache",
    vomiting: "Vomiting",
    diarrhoea: "Diarrhoea",
};

function readSessionJson(
    key
) {
    try {
        return JSON.parse(
            sessionStorage.getItem(
                key
            ) || "null"
        );
    } catch {
        return null;
    }
}

function createId(prefix) {
    return `${prefix}-${Date.now()}-${Math.random()
        .toString(16)
        .slice(2)}`;
}

function makeStartingMessage(
    language
) {
    const content =
        STARTING_MESSAGES[language] ||
        STARTING_MESSAGES.English;

    return {
        id: createId("assistant"),
        role: "assistant",
        originalText:
            content.originalText,
        translatedText:
            content.translatedText,
    };
}

function normalizeConfidence(
    value
) {
    const numeric = Number(value);

    if (!Number.isFinite(numeric)) {
        return 70;
    }

    return Math.min(
        100,
        Math.max(
            0,
            Math.round(numeric)
        )
    );
}

function mergeSymptoms(
    previous,
    incoming
) {
    const result = [
        ...previous,
    ];

    for (const symptom of incoming) {
        const name = String(
            symptom?.name || ""
        ).trim();

        if (!name) {
            continue;
        }

        const existingIndex =
            result.findIndex(
                (item) =>
                    item.name.toLowerCase() ===
                    name.toLowerCase()
            );

        const normalized = {
            id:
                existingIndex >= 0
                    ? result[existingIndex].id
                    : symptom.id ||
                      createId("symptom"),

            name,

            confidence:
                normalizeConfidence(
                    symptom.confidence
                ),

            status:
                symptom.status ===
                    "confirmed"
                    ? "confirmed"
                    : "needs-verification",

            evidence: String(
                symptom.evidence || ""
            ).trim(),
        };

        if (existingIndex >= 0) {
            result[existingIndex] = {
                ...result[existingIndex],
                ...normalized,

                confidence: Math.max(
                    result[existingIndex]
                        .confidence || 0,
                    normalized.confidence
                ),

                status:
                    result[existingIndex]
                        .status ===
                        "confirmed"
                        ? "confirmed"
                        : normalized.status,
            };
        } else {
            result.push(normalized);
        }
    }

    return result;
}

function calculateWarnings(
    vitals,
    symptoms
) {
    const warnings = [];

    const oxygen = Number(
        vitals.oxygen
    );

    const temperature = Number(
        vitals.temperature
    );

    const heartRate = Number(
        vitals.heartRate
    );

    const respiratoryRate =
        Number(
            vitals.respiratoryRate
        );

    if (
        vitals.oxygen !== "" &&
        Number.isFinite(oxygen) &&
        oxygen < 90
    ) {
        warnings.push({
            id: "critical-oxygen",

            severity: "critical",

            title:
                "Critical oxygen warning",

            reason: `SpO₂ is ${oxygen}%. Verify the measurement immediately.`,

            rule:
                "CRITICAL_LOW_OXYGEN",
        });
    } else if (
        vitals.oxygen !== "" &&
        Number.isFinite(oxygen) &&
        oxygen < 94
    ) {
        warnings.push({
            id: "urgent-oxygen",

            severity: "urgent",

            title:
                "Reduced oxygen warning",

            reason: `SpO₂ is ${oxygen}%. Repeat the measurement and continue prompt assessment.`,

            rule:
                "URGENT_LOW_OXYGEN",
        });
    }

    if (
        vitals.temperature !==
        "" &&
        Number.isFinite(
            temperature
        ) &&
        temperature >= 40
    ) {
        warnings.push({
            id: "critical-temperature",

            severity: "critical",

            title:
                "Critical temperature warning",

            reason: `Temperature is ${temperature}°C. Verify the measurement immediately.`,

            rule:
                "CRITICAL_VERY_HIGH_TEMPERATURE",
        });
    } else if (
        vitals.temperature !==
        "" &&
        Number.isFinite(
            temperature
        ) &&
        temperature >= 39
    ) {
        warnings.push({
            id: "urgent-temperature",

            severity: "urgent",

            title:
                "High temperature warning",

            reason: `Temperature is ${temperature}°C and requires prompt review.`,

            rule:
                "URGENT_HIGH_TEMPERATURE",
        });
    }

    if (
        vitals.heartRate !== "" &&
        Number.isFinite(
            heartRate
        ) &&
        heartRate > 130
    ) {
        warnings.push({
            id: "critical-heart-rate",

            severity: "critical",

            title:
                "Critical heart-rate warning",

            reason: `Heart rate is ${heartRate} bpm. Verify the measurement immediately.`,

            rule:
                "CRITICAL_HIGH_HEART_RATE",
        });
    }

    if (
        vitals.respiratoryRate !==
        "" &&
        Number.isFinite(
            respiratoryRate
        ) &&
        respiratoryRate > 30
    ) {
        warnings.push({
            id:
                "critical-respiratory-rate",

            severity: "critical",

            title:
                "Critical respiratory-rate warning",

            reason: `Respiratory rate is ${respiratoryRate}/min. Verify the measurement immediately.`,

            rule:
                "CRITICAL_HIGH_RESPIRATORY_RATE",
        });
    }

    const breathing =
        symptoms.find((symptom) =>
            symptom.name
                .toLowerCase()
                .includes("breathing")
        );

    if (breathing) {
        warnings.push({
            id:
                "breathing-difficulty",

            severity: "urgent",

            title:
                breathing.status ===
                    "confirmed"
                    ? "Breathing difficulty reported"
                    : "Breathing symptom requires verification",

            reason:
                breathing.status ===
                    "confirmed"
                    ? "Breathing difficulty was confirmed and requires prompt assessment."
                    : "Confirm whether breathing difficulty is currently present.",

            rule:
                "URGENT_BREATHING_DIFFICULTY",
        });
    }

    return warnings;
}

function formatSymptomsForBackend(
    symptoms
) {
    return symptoms.map(
        (symptom) => ({
            name: symptom.name,

            confidence:
                symptom.status ===
                    "needs-verification"
                    ? `${symptom.confidence}% — Verify`
                    : `${symptom.confidence}% confidence`,

            status: symptom.status,

            evidence:
                symptom.evidence || "",
        })
    );
}

export default function ClinicalAssessment() {
    const navigate = useNavigate();
    const location = useLocation();

    const patient = useMemo(
        () =>
            location.state?.patient ||
            readSessionJson(
                "currentPatient"
            ),
        [location.state]
    );

    const previousDraft =
        useMemo(
            () =>
                readSessionJson(
                    "currentAssessmentDraft"
                ),
            []
        );

    const initialMessage =
        useMemo(
            () =>
                makeStartingMessage(
                    patient?.language ||
                    "English"
                ),
            [patient?.language]
        );

    const [vitals, setVitals] =
        useState(
            previousDraft?.vitals || {
                temperature: "",
                heartRate: "",
                systolic: "",
                diastolic: "",
                oxygen: "",
                respiratoryRate: "",
            }
        );

    const [
        conversation,
        setConversation,
    ] = useState(
        previousDraft?.conversation ||
        [initialMessage]
    );

    const [
        symptoms,
        setSymptoms,
    ] = useState(
        previousDraft?.symptoms ||
        []
    );

    const [
        messageInput,
        setMessageInput,
    ] = useState("");

    const [
        conversationLoading,
        setConversationLoading,
    ] = useState(false);

    const [
        conversationError,
        setConversationError,
    ] = useState("");

    const [
        aiAvailable,
        setAiAvailable,
    ] = useState(true);

    const [
        conversationComplete,
        setConversationComplete,
    ] = useState(false);

    const [
        isListening,
        setIsListening,
    ] = useState(false);

    const [
        voiceError,
        setVoiceError,
    ] = useState("");

    const [
        newSymptom,
        setNewSymptom,
    ] = useState("");

    const [
        showAddSymptom,
        setShowAddSymptom,
    ] = useState(false);

    const [
        validationError,
        setValidationError,
    ] = useState("");

    const recognitionRef =
        useRef(null);

    const bottomRef =
        useRef(null);

    const warnings = useMemo(
        () =>
            calculateWarnings(
                vitals,
                symptoms
            ),
        [vitals, symptoms]
    );

    useEffect(() => {
        bottomRef.current?.scrollIntoView({
            behavior: "smooth",
        });
    }, [conversation]);

    useEffect(() => {
        return () => {
            recognitionRef.current?.stop?.();
            window.speechSynthesis?.cancel?.();
        };
    }, []);

    useEffect(() => {
        if (!patient) {
            return;
        }

        sessionStorage.setItem(
            "currentAssessmentDraft",
            JSON.stringify({
                patient,
                vitals,
                symptoms,
                conversation,
            })
        );
    }, [
        conversation,
        patient,
        symptoms,
        vitals,
    ]);

    if (!patient) {
        return (
            <main className="min-h-screen bg-slate-50 p-6">
                <div className="mx-auto max-w-3xl rounded-2xl border border-red-200 bg-red-50 p-6">
                    <h1 className="text-xl font-bold text-red-800">
                        Patient information unavailable
                    </h1>

                    <p className="mt-2 text-red-700">
                        Begin a new assessment before opening the clinical workspace.
                    </p>

                    <button
                        type="button"
                        onClick={() =>
                            navigate(
                                "/assessment"
                            )
                        }
                        className="mt-5 rounded-xl bg-red-600 px-5 py-3 font-semibold text-white"
                    >
                        Start New Assessment
                    </button>
                </div>
            </main>
        );
    }

    function updateVital(
        field,
        value
    ) {
        setVitals((previous) => ({
            ...previous,
            [field]: value,
        }));

        setValidationError("");
    }

    async function submitMessage() {
        const patientMessage =
            messageInput.trim();

        if (
            !patientMessage ||
            conversationLoading ||
            conversationComplete
        ) {
            return;
        }

        setConversationError("");
        setConversationLoading(true);

        const patientEntry = {
            id: createId("patient"),

            role: "patient",

            originalText: patientMessage,

            translatedText: "",

            questionKey: null,

            questionType: null,
        };

        const conversationBeforeResponse = [
            ...conversation,
            patientEntry,
        ];

        setConversation(
            conversationBeforeResponse
        );

        setMessageInput("");

        try {
            const response =
                await sendConversationTurn({
                    patient,

                    vitals,

                    patientMessage,

                    conversation:
                        conversationBeforeResponse,

                    existingSymptoms:
                        symptoms,

                    language:
                        patient.language ||
                        "English",
                });

            const translatedPatientEntry = {
                ...patientEntry,

                translatedText:
                    response.patientReplyEnglish ||
                    patientMessage,
            };

            const assistantEntry = {
                id: createId("assistant"),

                role: "assistant",

                originalText:
                    response.assistantMessage ||
                    "Please continue describing your symptoms.",

                translatedText:
                    response.assistantMessageEnglish ||
                    response.nextQuestionEnglish ||
                    "",

                questionKey:
                    response.questionKey ||
                    null,

                questionType:
                    response.questionType ||
                    null,
            };

            setConversation([
                ...conversation,
                translatedPatientEntry,
                assistantEntry,
            ]);

            const extractedSymptoms =
                Array.isArray(
                    response.symptoms
                )
                    ? response.symptoms.map(
                        (symptom) => ({
                            name:
                                symptom.name ||
                                SYMPTOM_NAMES[symptom.id] ||
                                symptom.id ||
                                "Unknown symptom",

                            confidence:
                                typeof symptom.confidence ===
                                    "number"
                                    ? symptom.confidence <= 1
                                        ? symptom.confidence * 100
                                        : symptom.confidence
                                    : 70,

                            status:
                                symptom.present === false
                                    ? "needs-verification"
                                    : "confirmed",

                            evidence:
                                symptom.evidence ||
                                response.patientReplyEnglish ||
                                patientMessage,
                        })
                    )
                    : [];

            setSymptoms((previous) =>
                mergeSymptoms(
                    previous,
                    extractedSymptoms
                )
            );

            setConversationComplete(
                response.conversationComplete ===
                true
            );

            setAiAvailable(
                response.aiAvailable !==
                false
            );
        } catch (error) {
            console.error(
                "Conversation request failed:",
                error
            );

            setConversationError(
                error.message ||
                "The AI conversation could not continue."
            );

            setAiAvailable(false);
        } finally {
            setConversationLoading(false);
        }
    }
    function startListening() {
        setVoiceError("");

        const SpeechRecognition =
            window.SpeechRecognition ||
            window.webkitSpeechRecognition;

        if (!SpeechRecognition) {
            setVoiceError(
                "Speech recognition is unavailable in this browser. Type the response instead."
            );

            return;
        }

        const recognition =
            new SpeechRecognition();

        recognition.lang =
            SPEECH_LANGUAGE_CODES[
            patient.language
            ] || "en-IN";

        recognition.continuous = false;
        recognition.interimResults = true;

        recognition.onstart = () => {
            setIsListening(true);
        };

        recognition.onresult = (
            event
        ) => {
            let transcript = "";

            for (
                let index =
                    event.resultIndex;
                index <
                event.results.length;
                index += 1
            ) {
                transcript +=
                    event.results[index][0]
                        .transcript;
            }

            setMessageInput(
                transcript.trim()
            );
        };

        recognition.onerror = (
            event
        ) => {
            setVoiceError(
                `Voice recognition error: ${event.error}. Text input remains available.`
            );

            setIsListening(false);
        };

        recognition.onend = () => {
            setIsListening(false);
        };

        recognitionRef.current =
            recognition;

        recognition.start();
    }

    function stopListening() {
        recognitionRef.current?.stop?.();

        setIsListening(false);
    }

    function speakText(text) {
        if (
            !(
                "speechSynthesis" in
                window
            )
        ) {
            setVoiceError(
                "Voice playback is unavailable in this browser."
            );

            return;
        }

        window.speechSynthesis.cancel();

        const utterance =
            new SpeechSynthesisUtterance(
                text
            );

        utterance.lang =
            SPEECH_LANGUAGE_CODES[
            patient.language
            ] || "en-IN";

        window.speechSynthesis.speak(
            utterance
        );
    }

    function updateSymptomStatus(
        id,
        status
    ) {
        setSymptoms((previous) =>
            previous.map((symptom) =>
                symptom.id === id
                    ? {
                        ...symptom,
                        status,
                    }
                    : symptom
            )
        );
    }

    function removeSymptom(id) {
        setSymptoms((previous) =>
            previous.filter(
                (symptom) =>
                    symptom.id !== id
            )
        );
    }

    function addSymptom() {
        const name =
            newSymptom.trim();

        if (!name) {
            return;
        }

        const alreadyExists =
            symptoms.some(
                (symptom) =>
                    symptom.name.toLowerCase() ===
                    name.toLowerCase()
            );

        if (!alreadyExists) {
            setSymptoms((previous) => [
                ...previous,

                {
                    id: createId(
                        "symptom"
                    ),

                    name,

                    confidence: 100,

                    status: "confirmed",

                    evidence:
                        "Added manually by nurse.",
                },
            ]);
        }

        setNewSymptom("");
        setShowAddSymptom(false);
    }

    function resetConversation() {
        setConversation([
            makeStartingMessage(
                patient.language
            ),
        ]);

        setSymptoms([]);

        setConversationComplete(
            false
        );

        setConversationError("");

        setAiAvailable(true);
    }

    function validateAssessment() {
        const requiredFields = [
            "temperature",
            "heartRate",
            "systolic",
            "diastolic",
            "oxygen",
            "respiratoryRate",
        ];

        const missing =
            requiredFields.filter(
                (field) =>
                    String(
                        vitals[field] ?? ""
                    ).trim() === ""
            );

        if (missing.length > 0) {
            setValidationError(
                "Complete every vital-sign field before continuing."
            );

            return false;
        }

        const systolic = Number(
            vitals.systolic
        );

        const diastolic = Number(
            vitals.diastolic
        );

        if (
            !Number.isFinite(
                systolic
            ) ||
            !Number.isFinite(
                diastolic
            ) ||
            systolic <= diastolic
        ) {
            setValidationError(
                "Systolic blood pressure must be greater than diastolic blood pressure."
            );

            return false;
        }

        if (
            symptoms.length === 0
        ) {
            setValidationError(
                "Record at least one symptom before continuing."
            );

            return false;
        }

        setValidationError("");

        return true;
    }

    function continueToReview() {
        if (!validateAssessment()) {
            return;
        }

        const assessmentData = {
            patient,

            vitals,

            symptoms:
                formatSymptomsForBackend(
                    symptoms
                ),

            conversation,

            provisionalWarnings:
                warnings,

            conversationMetadata: {
                aiAvailable,

                complete:
                    conversationComplete,

                language:
                    patient.language,

                messageCount:
                    conversation.length,
            },
        };

        sessionStorage.setItem(
            "currentAssessmentDraft",
            JSON.stringify(
                assessmentData
            )
        );

        navigate(
            "/verification",
            {
                state:
                    assessmentData,
            }
        );
    }

    const hasCriticalWarning =
        warnings.some(
            (warning) =>
                warning.severity ===
                "critical"
        );

    return (
        <main
            className={`min-h-screen ${hasCriticalWarning
                ? "bg-red-50"
                : "bg-slate-50"
                }`}
        >
            <header
                className={`border-b ${hasCriticalWarning
                    ? "border-red-200 bg-red-700"
                    : "border-slate-200 bg-white"
                    }`}
            >
                <div className="mx-auto flex max-w-7xl flex-col justify-between gap-4 px-4 py-5 sm:px-6 lg:flex-row lg:items-center">
                    <div className="flex items-center gap-4">
                        <div
                            className={`flex h-12 w-12 items-center justify-center rounded-2xl ${hasCriticalWarning
                                ? "bg-white/15"
                                : "bg-blue-600"
                                }`}
                        >
                            <Stethoscope className="h-6 w-6 text-white" />
                        </div>

                        <div>
                            <p
                                className={`text-sm font-semibold uppercase tracking-wide ${hasCriticalWarning
                                    ? "text-red-100"
                                    : "text-blue-600"
                                    }`}
                            >
                                Step 2 of 4
                            </p>

                            <h1
                                className={`text-2xl font-bold ${hasCriticalWarning
                                    ? "text-white"
                                    : "text-slate-900"
                                    }`}
                            >
                                Combined Clinical Assessment
                            </h1>

                            <p
                                className={`mt-1 text-sm ${hasCriticalWarning
                                    ? "text-red-100"
                                    : "text-slate-500"
                                    }`}
                            >
                                Record vital signs while speaking with the patient.
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <span
                            className={`inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm font-semibold ${hasCriticalWarning
                                ? "bg-white/15 text-white"
                                : "bg-blue-50 text-blue-700"
                                }`}
                        >
                            <Languages className="h-4 w-4" />

                            {patient.language}
                        </span>

                        <span
                            className={`inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm font-semibold ${aiAvailable
                                ? hasCriticalWarning
                                    ? "bg-white/15 text-white"
                                    : "bg-emerald-50 text-emerald-700"
                                : "bg-amber-100 text-amber-800"
                                }`}
                        >
                            <Sparkles className="h-4 w-4" />

                            {aiAvailable
                                ? "Local AI Ready"
                                : "Manual Fallback"}
                        </span>
                    </div>
                </div>
            </header>

            <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
                {hasCriticalWarning && (
                    <section className="mb-6 flex gap-4 rounded-2xl border border-red-300 bg-red-100 p-5 text-red-900">
                        <ShieldAlert className="h-7 w-7 shrink-0" />

                        <div>
                            <h2 className="font-black">
                                Provisional Critical Warning
                            </h2>

                            <p className="mt-1 text-sm">
                                Verify the recorded values immediately. The final priority will be calculated after nurse review.
                            </p>
                        </div>
                    </section>
                )}

                <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                        <div className="flex items-center gap-3">
                            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100">
                                <UserRound className="h-5 w-5 text-slate-600" />
                            </div>

                            <div>
                                <p className="font-bold text-slate-900">
                                    {
                                        patient.patientName
                                    }
                                </p>

                                <p className="text-sm text-slate-500">
                                    {patient.age} years •{" "}
                                    {patient.gender} •{" "}
                                    {patient.language}
                                </p>
                            </div>
                        </div>

                        <p className="max-w-xl text-sm text-slate-500">
                            The conversation and vital-entry panels operate independently so the nurse can use both simultaneously.
                        </p>
                    </div>
                </section>

                <div className="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
                    <section className="flex min-h-[680px] flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
                        <div className="flex items-center justify-between border-b border-slate-100 p-5">
                            <div>
                                <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
                                    <Bot className="h-5 w-5 text-blue-600" />

                                    Multilingual Conversation
                                </h2>

                                <p className="mt-1 text-sm text-slate-500">
                                    Local AI translation, symptom extraction, and focused follow-up.
                                </p>
                            </div>

                            <button
                                type="button"
                                onClick={
                                    resetConversation
                                }
                                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50"
                            >
                                <RotateCcw className="h-4 w-4" />

                                Reset
                            </button>
                        </div>

                        <div className="flex-1 space-y-4 overflow-y-auto bg-slate-50/70 p-5">
                            {conversation.map(
                                (message) => (
                                    <article
                                        key={message.id}
                                        className={`flex ${message.role ===
                                            "patient"
                                            ? "justify-end"
                                            : "justify-start"
                                            }`}
                                    >
                                        <div
                                            className={`max-w-[88%] rounded-2xl px-4 py-3 shadow-sm ${message.role ===
                                                "patient"
                                                ? "bg-blue-600 text-white"
                                                : "border border-slate-200 bg-white text-slate-800"
                                                }`}
                                        >
                                            <div className="mb-2 flex items-center justify-between gap-4">
                                                <p className="text-xs font-bold uppercase tracking-wide opacity-70">
                                                    {message.role ===
                                                        "patient"
                                                        ? "Patient"
                                                        : "Clinical Assistant"}
                                                </p>

                                                {message.role ===
                                                    "assistant" && (
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                speakText(
                                                                    message.originalText
                                                                )
                                                            }
                                                            className="rounded-full p-1 hover:bg-slate-100"
                                                            aria-label="Play assistant response"
                                                        >
                                                            <Volume2 className="h-4 w-4 text-blue-600" />
                                                        </button>
                                                    )}
                                            </div>

                                            <p className="leading-6">
                                                {
                                                    message.originalText
                                                }
                                            </p>

                                            {message.translatedText &&
                                                message.translatedText !==
                                                message.originalText && (
                                                    <p className="mt-3 border-t border-current/10 pt-3 text-sm opacity-75">
                                                        English:{" "}
                                                        {
                                                            message.translatedText
                                                        }
                                                    </p>
                                                )}
                                        </div>
                                    </article>
                                )
                            )}

                            {conversationLoading && (
                                <div className="flex justify-start">
                                    <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-500 shadow-sm">
                                        <LoaderCircle className="h-4 w-4 animate-spin text-blue-600" />

                                        Local AI is preparing the next question...
                                    </div>
                                </div>
                            )}

                            <div ref={bottomRef} />
                        </div>

                        <div className="border-t border-slate-100 p-4">
                            {conversationError && (
                                <div className="mb-3 flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                                    <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />

                                    {conversationError}
                                </div>
                            )}

                            {voiceError && (
                                <div className="mb-3 flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                                    <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />

                                    {voiceError}
                                </div>
                            )}

                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    onClick={
                                        isListening
                                            ? stopListening
                                            : startListening
                                    }
                                    className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-white transition ${isListening
                                        ? "animate-pulse bg-red-600"
                                        : "bg-blue-600 hover:bg-blue-700"
                                        }`}
                                    aria-label={
                                        isListening
                                            ? "Stop recording"
                                            : "Start recording"
                                    }
                                >
                                    {isListening ? (
                                        <MicOff className="h-5 w-5" />
                                    ) : (
                                        <Mic className="h-5 w-5" />
                                    )}
                                </button>

                                <input
                                    type="text"
                                    value={messageInput}
                                    disabled={
                                        conversationLoading
                                    }
                                    onChange={(event) =>
                                        setMessageInput(
                                            event.target.value
                                        )
                                    }
                                    onKeyDown={(event) => {
                                        if (
                                            event.key ===
                                            "Enter"
                                        ) {
                                            event.preventDefault();
                                            submitMessage();
                                        }
                                    }}
                                    placeholder={
                                        isListening
                                            ? "Listening..."
                                            : `Speak or type in ${patient.language}...`
                                    }
                                    className="min-w-0 flex-1 rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-100"
                                />

                                <button
                                    type="button"
                                    disabled={
                                        conversationLoading ||
                                        !messageInput.trim()
                                    }
                                    onClick={
                                        submitMessage
                                    }
                                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                                    aria-label="Send patient response"
                                >
                                    <Send className="h-5 w-5" />
                                </button>
                            </div>

                            <p className="mt-2 text-xs text-slate-400">
                                Current microphone capture uses browser speech recognition. The next integration replaces this layer with offline Whisper.
                            </p>
                        </div>
                    </section>

                    <div className="space-y-6">
                        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
                            <div className="mb-5 flex items-center gap-3">
                                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-50">
                                    <HeartPulse className="h-5 w-5 text-red-600" />
                                </div>

                                <div>
                                    <h2 className="text-lg font-bold text-slate-900">
                                        Recorded Vitals
                                    </h2>

                                    <p className="text-sm text-slate-500">
                                        Enter measurements during the conversation.
                                    </p>
                                </div>
                            </div>

                            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
                                <label>
                                    <span className="text-sm font-semibold text-slate-700">
                                        Temperature
                                    </span>

                                    <div className="mt-2 flex">
                                        <input
                                            type="number"
                                            step="0.1"
                                            value={
                                                vitals.temperature
                                            }
                                            onChange={(event) =>
                                                updateVital(
                                                    "temperature",
                                                    event.target.value
                                                )
                                            }
                                            className="min-w-0 flex-1 rounded-l-xl border border-slate-300 px-3 py-3 outline-none focus:border-blue-500"
                                        />

                                        <span className="flex items-center rounded-r-xl border border-l-0 border-slate-300 bg-slate-50 px-3 text-sm text-slate-500">
                                            °C
                                        </span>
                                    </div>
                                </label>

                                <label>
                                    <span className="text-sm font-semibold text-slate-700">
                                        Heart Rate
                                    </span>

                                    <div className="mt-2 flex">
                                        <input
                                            type="number"
                                            value={
                                                vitals.heartRate
                                            }
                                            onChange={(event) =>
                                                updateVital(
                                                    "heartRate",
                                                    event.target.value
                                                )
                                            }
                                            className="min-w-0 flex-1 rounded-l-xl border border-slate-300 px-3 py-3 outline-none focus:border-blue-500"
                                        />

                                        <span className="flex items-center rounded-r-xl border border-l-0 border-slate-300 bg-slate-50 px-3 text-sm text-slate-500">
                                            bpm
                                        </span>
                                    </div>
                                </label>

                                <label className="sm:col-span-2 xl:col-span-1 2xl:col-span-2">
                                    <span className="text-sm font-semibold text-slate-700">
                                        Blood Pressure
                                    </span>

                                    <div className="mt-2 grid grid-cols-[1fr_auto_1fr_auto]">
                                        <input
                                            type="number"
                                            value={
                                                vitals.systolic
                                            }
                                            onChange={(event) =>
                                                updateVital(
                                                    "systolic",
                                                    event.target.value
                                                )
                                            }
                                            placeholder="120"
                                            className="min-w-0 rounded-l-xl border border-slate-300 px-3 py-3 outline-none focus:border-blue-500"
                                        />

                                        <span className="flex items-center border-y border-slate-300 bg-slate-50 px-3 text-slate-400">
                                            /
                                        </span>

                                        <input
                                            type="number"
                                            value={
                                                vitals.diastolic
                                            }
                                            onChange={(event) =>
                                                updateVital(
                                                    "diastolic",
                                                    event.target.value
                                                )
                                            }
                                            placeholder="80"
                                            className="min-w-0 border border-slate-300 px-3 py-3 outline-none focus:border-blue-500"
                                        />

                                        <span className="flex items-center rounded-r-xl border border-l-0 border-slate-300 bg-slate-50 px-3 text-xs text-slate-500">
                                            mmHg
                                        </span>
                                    </div>
                                </label>

                                <label>
                                    <span className="text-sm font-semibold text-slate-700">
                                        SpO₂
                                    </span>

                                    <div className="mt-2 flex">
                                        <input
                                            type="number"
                                            value={
                                                vitals.oxygen
                                            }
                                            onChange={(event) =>
                                                updateVital(
                                                    "oxygen",
                                                    event.target.value
                                                )
                                            }
                                            className="min-w-0 flex-1 rounded-l-xl border border-slate-300 px-3 py-3 outline-none focus:border-blue-500"
                                        />

                                        <span className="flex items-center rounded-r-xl border border-l-0 border-slate-300 bg-slate-50 px-3 text-sm text-slate-500">
                                            %
                                        </span>
                                    </div>
                                </label>

                                <label>
                                    <span className="text-sm font-semibold text-slate-700">
                                        Respiratory Rate
                                    </span>

                                    <div className="mt-2 flex">
                                        <input
                                            type="number"
                                            value={
                                                vitals.respiratoryRate
                                            }
                                            onChange={(event) =>
                                                updateVital(
                                                    "respiratoryRate",
                                                    event.target.value
                                                )
                                            }
                                            className="min-w-0 flex-1 rounded-l-xl border border-slate-300 px-3 py-3 outline-none focus:border-blue-500"
                                        />

                                        <span className="flex items-center rounded-r-xl border border-l-0 border-slate-300 bg-slate-50 px-3 text-sm text-slate-500">
                                            /min
                                        </span>
                                    </div>
                                </label>
                            </div>
                        </section>

                        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
                            <div className="mb-4 flex items-center justify-between gap-3">
                                <div>
                                    <h2 className="text-lg font-bold text-slate-900">
                                        Extracted Symptoms
                                    </h2>

                                    <p className="text-sm text-slate-500">
                                        Confirm or correct local AI extraction.
                                    </p>
                                </div>

                                <button
                                    type="button"
                                    onClick={() =>
                                        setShowAddSymptom(
                                            true
                                        )
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-100"
                                >
                                    <Plus className="h-4 w-4" />

                                    Add
                                </button>
                            </div>

                            {showAddSymptom && (
                                <div className="mb-4 flex gap-2 rounded-xl bg-slate-50 p-3">
                                    <input
                                        value={newSymptom}
                                        onChange={(event) =>
                                            setNewSymptom(
                                                event.target.value
                                            )
                                        }
                                        onKeyDown={(event) => {
                                            if (
                                                event.key ===
                                                "Enter"
                                            ) {
                                                event.preventDefault();
                                                addSymptom();
                                            }
                                        }}
                                        placeholder="Symptom name"
                                        className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 outline-none"
                                    />

                                    <button
                                        type="button"
                                        onClick={addSymptom}
                                        className="rounded-lg bg-blue-600 px-3 text-white"
                                    >
                                        <Check className="h-4 w-4" />
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => {
                                            setShowAddSymptom(
                                                false
                                            );

                                            setNewSymptom("");
                                        }}
                                        className="rounded-lg border border-slate-300 px-3 text-slate-500"
                                    >
                                        <X className="h-4 w-4" />
                                    </button>
                                </div>
                            )}

                            <div className="space-y-3">
                                {symptoms.map(
                                    (symptom) => (
                                        <article
                                            key={symptom.id}
                                            className="rounded-xl border border-slate-200 p-3"
                                        >
                                            <div className="flex items-start justify-between gap-3">
                                                <div>
                                                    <p className="font-semibold text-slate-900">
                                                        {symptom.name}
                                                    </p>

                                                    <p className="mt-1 text-xs text-slate-500">
                                                        Confidence:{" "}
                                                        {
                                                            symptom.confidence
                                                        }
                                                        %
                                                    </p>

                                                    {symptom.evidence && (
                                                        <p className="mt-1 text-xs italic text-slate-400">
                                                            “
                                                            {
                                                                symptom.evidence
                                                            }
                                                            ”
                                                        </p>
                                                    )}
                                                </div>

                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        removeSymptom(
                                                            symptom.id
                                                        )
                                                    }
                                                    className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"
                                                    aria-label="Remove symptom"
                                                >
                                                    <Trash2 className="h-4 w-4" />
                                                </button>
                                            </div>

                                            <div className="mt-3 flex gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        updateSymptomStatus(
                                                            symptom.id,
                                                            "confirmed"
                                                        )
                                                    }
                                                    className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold ${symptom.status ===
                                                        "confirmed"
                                                        ? "bg-emerald-600 text-white"
                                                        : "border border-slate-200 text-slate-600"
                                                        }`}
                                                >
                                                    Confirmed
                                                </button>

                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        updateSymptomStatus(
                                                            symptom.id,
                                                            "needs-verification"
                                                        )
                                                    }
                                                    className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold ${symptom.status ===
                                                        "needs-verification"
                                                        ? "bg-amber-500 text-white"
                                                        : "border border-slate-200 text-slate-600"
                                                        }`}
                                                >
                                                    Verify
                                                </button>
                                            </div>
                                        </article>
                                    )
                                )}

                                {symptoms.length ===
                                    0 && (
                                        <div className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500">
                                            Symptoms extracted from the patient conversation will appear here.
                                        </div>
                                    )}
                            </div>
                        </section>
                    </div>
                </div>

                {warnings.length > 0 && (
                    <section className="mt-6 rounded-3xl border border-amber-200 bg-amber-50 p-5">
                        <div className="mb-4 flex items-center gap-3">
                            <ShieldAlert className="h-6 w-6 text-amber-700" />

                            <div>
                                <h2 className="font-bold text-amber-900">
                                    Provisional Safety Warnings
                                </h2>

                                <p className="text-sm text-amber-800">
                                    These findings require verification. The final triage result is calculated after nurse review.
                                </p>
                            </div>
                        </div>

                        <div className="grid gap-3 md:grid-cols-2">
                            {warnings.map(
                                (warning) => (
                                    <article
                                        key={warning.id}
                                        className={`rounded-xl border p-4 ${warning.severity ===
                                            "critical"
                                            ? "border-red-200 bg-red-50"
                                            : "border-amber-200 bg-white"
                                            }`}
                                    >
                                        <p className="font-bold text-slate-900">
                                            {warning.title}
                                        </p>

                                        <p className="mt-2 text-sm text-slate-600">
                                            {warning.reason}
                                        </p>

                                        <p className="mt-3 font-mono text-xs text-slate-400">
                                            {warning.rule}
                                        </p>
                                    </article>
                                )
                            )}
                        </div>
                    </section>
                )}

                {validationError && (
                    <div className="mt-6 flex gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-red-700">
                        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />

                        <p className="text-sm font-medium">
                            {validationError}
                        </p>
                    </div>
                )}

                <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
                    <button
                        type="button"
                        onClick={() =>
                            navigate(
                                "/assessment",
                                {
                                    state: {
                                        patient,
                                    },
                                }
                            )
                        }
                        className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-6 py-3.5 font-semibold text-slate-700 hover:bg-slate-50"
                    >
                        <ArrowLeft className="h-5 w-5" />

                        Back to Patient Details
                    </button>

                    <button
                        type="button"
                        onClick={
                            continueToReview
                        }
                        className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-3.5 font-semibold text-white hover:bg-blue-700"
                    >
                        Review Assessment

                        <ArrowRight className="h-5 w-5" />
                    </button>
                </div>
            </div>
        </main>
    );
}
