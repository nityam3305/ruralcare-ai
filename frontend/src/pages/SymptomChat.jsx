import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bot,
  CheckCircle2,
  Loader2,
  MessageCircle,
  Send,
  ShieldCheck,
  User,
} from "lucide-react";

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5000";

function createMessage({
  role,
  content,
  questionKey = null,
  questionType = null,
}) {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    role,
    content,
    questionKey,
    questionType,
    timestamp: new Date().toISOString(),
  };
}

function getPatientFromState(state) {
  return (
    state?.patient ||
    state?.patientData ||
    state?.formData || {
      name: "",
      age: "",
      gender: "",
      language: "English",
      notes: "",
    }
  );
}

function getVitalsFromState(state) {
  return (
    state?.vitals ||
    state?.patientVitals || {
      temperature: "",
      heartRate: "",
      bloodPressure: "",
      oxygenSaturation: "",
      respiratoryRate: "",
    }
  );
}

function formatLabel(value) {
  if (!value) {
    return "";
  }

  return String(value)
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function buildConversationForBackend(messages) {
  return messages.map((message) => ({
    role: message.role,
    content: message.content,
    questionKey: message.questionKey || null,
    questionType: message.questionType || null,
    timestamp: message.timestamp,
  }));
}

async function sendConversationTurn({
  patient,
  vitals,
  patientMessage,
  conversation,
  existingSymptoms,
  language,
}) {
  const controller = new AbortController();

  const timeoutId = window.setTimeout(() => {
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

    const responseText = await response.text();

    let data;

    try {
      data = responseText ? JSON.parse(responseText) : {};
    } catch {
      throw new Error(
        "The backend returned an invalid response. Check the backend terminal."
      );
    }

    if (!response.ok) {
      throw new Error(
        data?.message ||
          data?.error ||
          `Conversation request failed with status ${response.status}.`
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
        "Unable to connect to the backend. Make sure it is running on port 5000."
      );
    }

    throw error;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

function SymptomCard({ symptom }) {
  const attributes = symptom?.attributes || {};

  const confidence =
    typeof symptom?.confidence === "number" &&
    symptom.confidence > 0
      ? Math.round(symptom.confidence * 100)
      : null;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold text-slate-900">
            {symptom?.name ||
              formatLabel(symptom?.id) ||
              "Unknown symptom"}
          </p>

          <p className="mt-1 text-xs text-slate-500">
            {symptom?.present === false
              ? "Not currently present"
              : "Reported by patient"}
          </p>
        </div>

        {confidence !== null && (
          <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700">
            {confidence}%
          </span>
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {symptom?.duration && (
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-700">
            Duration: {symptom.duration}
          </span>
        )}

        {symptom?.severity && (
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-700">
            Severity: {symptom.severity}
          </span>
        )}

        {Object.entries(attributes)
          .filter(([, value]) => {
            return (
              value !== null &&
              value !== undefined &&
              value !== ""
            );
          })
          .map(([key, value]) => (
            <span
              key={key}
              className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-700"
            >
              {formatLabel(key)}:{" "}
              {typeof value === "boolean"
                ? value
                  ? "Yes"
                  : "No"
                : String(value)}
            </span>
          ))}
      </div>
    </div>
  );
}

export default function SymptomChat() {
  const location = useLocation();
  const navigate = useNavigate();
  const messageEndRef = useRef(null);

  const patient = useMemo(() => {
    return getPatientFromState(location.state);
  }, [location.state]);

  const vitals = useMemo(() => {
    return getVitalsFromState(location.state);
  }, [location.state]);

  const selectedLanguage =
    patient?.language ||
    location.state?.language ||
    "English";

  const initialSymptoms = Array.isArray(location.state?.symptoms)
    ? location.state.symptoms
    : Array.isArray(location.state?.extractedSymptoms)
      ? location.state.extractedSymptoms
      : [];

  const [input, setInput] = useState("");

  const [messages, setMessages] = useState(() => [
    createMessage({
      role: "assistant",
      content:
        "Namaste. I will ask a few questions to help the healthcare worker understand your symptoms. This is not a diagnosis. What is troubling you today?",
      questionKey: "general:initial",
      questionType: "general",
    }),
  ]);

  const [symptoms, setSymptoms] = useState(initialSymptoms);

  const [answeredInformation, setAnsweredInformation] =
    useState([]);

  const [completion, setCompletion] = useState({
    conversationComplete: false,
    reason: "",
    missingInformation: [],
  });

  const [redFlags, setRedFlags] = useState({
    hasRedFlag: false,
    highestLevel: "none",
    interruptConversation: false,
    requiresImmediateReview: false,
    flags: [],
    primaryFlag: null,
  });

  const [requiresNurseReview, setRequiresNurseReview] =
    useState(false);

  const [aiAvailable, setAiAvailable] = useState(null);
  const [provider, setProvider] = useState(null);
  const [warning, setWarning] = useState("");
  const [error, setError] = useState("");
  const [isSending, setIsSending] = useState(false);

  const conversationComplete =
    completion?.conversationComplete === true ||
    redFlags?.interruptConversation === true;

  const canContinue =
    symptoms.length > 0 ||
    conversationComplete ||
    requiresNurseReview ||
    redFlags?.hasRedFlag === true;

  useEffect(() => {
    messageEndRef.current?.scrollIntoView({
      behavior: "smooth",
    });
  }, [messages, isSending]);

  async function handleSendMessage(event) {
    event?.preventDefault();

    const patientMessage = input.trim();

    if (!patientMessage) {
      return;
    }

    if (isSending || conversationComplete) {
      return;
    }

    setError("");
    setWarning("");
    setInput("");
    setIsSending(true);

    /*
     * The conversation sent to the backend contains everything
     * that happened BEFORE the current patient response.
     *
     * The current response is separately sent as patientMessage.
     * This avoids sending the same patient message twice.
     */
    const previousConversation =
      buildConversationForBackend(messages);

    const patientMessageObject = createMessage({
      role: "patient",
      content: patientMessage,
    });

    setMessages((currentMessages) => [
      ...currentMessages,
      patientMessageObject,
    ]);

    try {
      const response = await sendConversationTurn({
        patient,
        vitals,
        patientMessage,
        conversation: previousConversation,
        existingSymptoms: symptoms,
        language: selectedLanguage,
      });

      console.log("Conversation response:", response);

      const nextAssistantMessage =
        response?.assistantMessage ||
        "Please provide some more information about your symptoms.";

      const assistantMessageObject = createMessage({
        role: "assistant",
        content: nextAssistantMessage,
        questionKey: response?.questionKey || null,
        questionType: response?.questionType || null,
      });

      setMessages((currentMessages) => [
        ...currentMessages,
        assistantMessageObject,
      ]);

      if (Array.isArray(response?.symptoms)) {
        setSymptoms(response.symptoms);
      }

      if (Array.isArray(response?.answeredInformation)) {
        setAnsweredInformation(
          response.answeredInformation
        );
      }

      setCompletion(
        response?.completion || {
          conversationComplete:
            response?.conversationComplete === true,
          reason: "",
          missingInformation: [],
        }
      );

      setRedFlags(
        response?.redFlags || {
          hasRedFlag: false,
          highestLevel: "none",
          interruptConversation: false,
          requiresImmediateReview: false,
          flags: [],
          primaryFlag: null,
        }
      );

      setRequiresNurseReview(
        response?.requiresNurseReview === true
      );

      setAiAvailable(response?.aiAvailable ?? null);
      setProvider(response?.provider || null);
      setWarning(response?.warning || "");
    } catch (requestError) {
      console.error(
        "Conversation request failed:",
        requestError
      );

      setError(
        requestError?.message ||
          "Unable to process the patient's response."
      );

      setInput(patientMessage);
    } finally {
      setIsSending(false);
    }
  }

  function handleKeyDown(event) {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent?.isComposing
    ) {
      event.preventDefault();
      handleSendMessage(event);
    }
  }

  function handleBack() {
    navigate(-1);
  }

  function handleContinue() {
    navigate("/nurse-verification", {
      state: {
        ...location.state,

        patient,
        patientData: patient,

        vitals,
        patientVitals: vitals,

        symptoms,
        extractedSymptoms: symptoms,

        conversation: messages,
        conversationHistory: messages,

        answeredInformation,
        completion,
        redFlags,
        requiresNurseReview,
        aiAvailable,
        provider,
      },
    });
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-600 text-white">
              <ShieldCheck className="h-6 w-6" />
            </div>

            <div>
              <h1 className="text-lg font-bold text-slate-900">
                Rural Care AI
              </h1>

              <p className="text-sm text-slate-500">
                Clinical Assistant
              </p>
            </div>
          </div>

          <div className="hidden text-right sm:block">
            <p className="text-sm font-semibold text-slate-800">
              Step 4 of 5
            </p>

            <p className="text-xs text-slate-500">
              Symptom conversation
            </p>
          </div>
        </div>

        <div className="h-1 bg-slate-100">
          <div className="h-full w-4/5 bg-blue-600" />
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">
              Symptom Conversation
            </h2>

            <p className="mt-1 text-sm text-slate-600">
              Collect the patient&apos;s symptoms before nurse
              verification.
            </p>
          </div>

          <button
            type="button"
            onClick={handleBack}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </button>
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(320px,0.7fr)]">
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 bg-slate-50 px-5 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-100 text-blue-700">
                  <MessageCircle className="h-5 w-5" />
                </div>

                <div>
                  <h3 className="font-semibold text-slate-900">
                    Clinical Assistant
                  </h3>

                  <p className="text-sm text-slate-500">
                    Patient: {patient?.name || "Not provided"} ·{" "}
                    {selectedLanguage}
                  </p>
                </div>
              </div>
            </div>

            {redFlags?.hasRedFlag && (
              <div className="border-b border-red-200 bg-red-50 px-5 py-4">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />

                  <div>
                    <p className="font-semibold text-red-800">
                      Immediate nurse review required
                    </p>

                    <p className="mt-1 text-sm text-red-700">
                      {redFlags?.primaryFlag?.message ||
                        redFlags?.primaryFlag?.reason ||
                        "A possible safety concern was detected."}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {warning && (
              <div className="border-b border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-800">
                {warning}
              </div>
            )}

            <div className="h-[480px] space-y-5 overflow-y-auto px-5 py-5">
              {messages.map((message) => {
                const isAssistant =
                  message.role === "assistant";

                return (
                  <div
                    key={message.id}
                    className={`flex gap-3 ${
                      isAssistant
                        ? "justify-start"
                        : "justify-end"
                    }`}
                  >
                    {isAssistant && (
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-700">
                        <Bot className="h-5 w-5" />
                      </div>
                    )}

                    <div className="max-w-[82%]">
                      <p
                        className={`mb-1 text-xs font-semibold ${
                          isAssistant
                            ? "text-slate-500"
                            : "text-right text-slate-500"
                        }`}
                      >
                        {isAssistant
                          ? "Clinical Assistant"
                          : "Patient"}
                      </p>

                      <div
                        className={`rounded-2xl px-4 py-3 text-sm leading-6 ${
                          isAssistant
                            ? "rounded-tl-sm bg-slate-100 text-slate-800"
                            : "rounded-tr-sm bg-blue-600 text-white"
                        }`}
                      >
                        {message.content}
                      </div>
                    </div>

                    {!isAssistant && (
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-700">
                        <User className="h-5 w-5" />
                      </div>
                    )}
                  </div>
                );
              })}

              {isSending && (
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-100 text-blue-700">
                    <Bot className="h-5 w-5" />
                  </div>

                  <div className="flex items-center gap-2 rounded-2xl rounded-tl-sm bg-slate-100 px-4 py-3 text-sm text-slate-600">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Understanding the patient&apos;s response...
                  </div>
                </div>
              )}

              <div ref={messageEndRef} />
            </div>

            <div className="border-t border-slate-200 p-4">
              {error && (
                <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  {error}
                </div>
              )}

              {conversationComplete ? (
                <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />

                  <div>
                    <p className="text-sm font-semibold text-emerald-800">
                      Symptom collection complete
                    </p>

                    <p className="text-xs text-emerald-700">
                      Continue to nurse verification.
                    </p>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={handleSendMessage}
                  className="flex items-end gap-3"
                >
                  <textarea
                    value={input}
                    onChange={(event) =>
                      setInput(event.target.value)
                    }
                    onKeyDown={handleKeyDown}
                    disabled={isSending}
                    rows={2}
                    placeholder={`Enter the patient's response in ${selectedLanguage}...`}
                    className="min-h-[52px] flex-1 resize-none rounded-xl border border-slate-300 px-4 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-100"
                  />

                  <button
                    type="submit"
                    disabled={!input.trim() || isSending}
                    className="inline-flex h-[52px] w-[52px] items-center justify-center rounded-xl bg-blue-600 text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                  >
                    {isSending ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : (
                      <Send className="h-5 w-5" />
                    )}
                  </button>
                </form>
              )}

              <p className="mt-3 text-xs text-slate-500">
                Press Enter to send. Use Shift + Enter for a new
                line.
              </p>
            </div>
          </section>

          <aside className="space-y-5">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="font-semibold text-slate-900">
                Patient Details
              </h3>

              <div className="mt-4 space-y-3 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">
                    Name
                  </span>

                  <span className="font-medium text-slate-800">
                    {patient?.name || "Not provided"}
                  </span>
                </div>

                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Age</span>

                  <span className="font-medium text-slate-800">
                    {patient?.age || "Not provided"}
                  </span>
                </div>

                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">
                    Gender
                  </span>

                  <span className="font-medium text-slate-800">
                    {patient?.gender || "Not provided"}
                  </span>
                </div>

                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">
                    Language
                  </span>

                  <span className="font-medium text-slate-800">
                    {selectedLanguage}
                  </span>
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-semibold text-slate-900">
                  Extracted Symptoms
                </h3>

                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                  {symptoms.length}
                </span>
              </div>

              <div className="mt-4 space-y-3">
                {symptoms.length > 0 ? (
                  symptoms.map((symptom, index) => (
                    <SymptomCard
                      key={
                        symptom?.id ||
                        `${symptom?.name}-${index}`
                      }
                      symptom={symptom}
                    />
                  ))
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500">
                    Symptoms will appear here after the
                    patient responds.
                  </div>
                )}
              </div>
            </section>

            <section className="rounded-2xl border border-blue-200 bg-blue-50 p-5">
              <div className="flex items-start gap-3">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />

                <div>
                  <h3 className="font-semibold text-blue-900">
                    AI triage support only
                  </h3>

                  <p className="mt-1 text-sm leading-6 text-blue-800">
                    This assistant collects symptom information.
                    It does not diagnose or replace a qualified
                    healthcare professional.
                  </p>
                </div>
              </div>
            </section>

            <button
              type="button"
              onClick={handleContinue}
              disabled={!canContinue || isSending}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              Continue to Nurse Verification
              <ArrowRight className="h-5 w-5" />
            </button>
          </aside>
        </div>
      </main>
    </div>
  );
}