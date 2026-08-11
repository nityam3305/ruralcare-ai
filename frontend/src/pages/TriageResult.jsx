import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  HeartPulse,
  Info,
  ShieldCheck,
  Stethoscope,
} from "lucide-react";

import {
  useLocation,
  useNavigate,
} from "react-router-dom";

import { apiRequest } from "../services/apiClient";
import { useAuth } from "../context/AuthContext.jsx";
import { clearAssessmentDraft } from "../services/assessmentDraft.js";
import { createSubmissionGate, submitWithBoundedRetry } from "../services/submissionRetry.js";
import ConnectivityIndicator from "../components/ConnectivityIndicator.jsx";
import {
  createClinicalSubmissionPayload,
  isConfirmedEmergencyResponse,
  unresolvedEmergencyResult,
} from "../services/emergencyHandoff";

function readAssessmentDraft() {
  try {
    return JSON.parse(
      sessionStorage.getItem(
        "currentAssessmentDraft"
      ) || "null"
    );
  } catch {
    return null;
  }
}

export default function TriageResult({
  assessmentData: assessmentDataProp,
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();

  const assessmentData = useMemo(() =>
    assessmentDataProp || location.state?.assessmentData || location.state ||
    readAssessmentDraft() || {}, [assessmentDataProp, location.state]);
  const isPersistedReview =
    location.state?.persistedAssessment === true && Boolean(assessmentData.assessmentId);

  const [clinicalSummary, setClinicalSummary] =
    useState(isPersistedReview ? assessmentData.clinicalReasoning || null : null);

  const [
    backendTriageResult,
    setBackendTriageResult,
  ] = useState(isPersistedReview ? assessmentData.triageResult || null : null);

  const [loading, setLoading] =
    useState(!isPersistedReview);

  const [error, setError] =
    useState("");
  const [submissionState, setSubmissionState] = useState("idle");
  const [confirmedHandoff, setConfirmedHandoff] = useState(isPersistedReview ? assessmentData.emergencyHandoff || null : null);

  const submissionGateRef = useRef(null);
  if (submissionGateRef.current === null) {
    submissionGateRef.current = createSubmissionGate();
  }

  const patient = useMemo(() => assessmentData.patient || {}, [assessmentData]);

  const vitals = useMemo(() => assessmentData.vitals || {}, [assessmentData]);

  const symptoms = useMemo(() => Array.isArray(assessmentData.symptoms)
    ? assessmentData.symptoms : [], [assessmentData]);

  const frontendTriageResult =
    assessmentData.triageResult || null;
  const emergencyRequested = assessmentData.emergencyInterruption === true ||
    assessmentData.immediateSafety?.active === true;

  const finalTriageResult =
    backendTriageResult ||
    (emergencyRequested ? unresolvedEmergencyResult() : frontendTriageResult) || {
      priority: "Routine",
      reasons: [
        "No triage result was available.",
      ],
      triggeredRules: [],
    };

  const triggeredRules = Array.isArray(
    finalTriageResult.triggeredRules
  )
    ? finalTriageResult.triggeredRules
    : [];

  useEffect(() => {
    if (!submissionGateRef.current.tryStart()) {
      return;
    }

    if (isPersistedReview) {
      return;
    }

    if (
      !patient ||
      Object.keys(patient).length === 0 ||
      !vitals ||
      Object.keys(vitals).length === 0
    ) {
      // This effect owns the request lifecycle and its missing-input state.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLoading(false);

      setError(
        "Patient assessment data was not received by the triage page."
      );

      console.error(
        "Missing TriageResult assessment data:",
        assessmentData
      );

      return;
    }

    async function fetchClinicalSummary() {
      setLoading(true);
      setError("");

      try {
        const requestBody = createClinicalSubmissionPayload(assessmentData);

        const response = await submitWithBoundedRetry(() => apiRequest(
          "/api/clinical-reasoning", {
            method: "POST",

            headers: {
              "Content-Type":
                "application/json",
            },

            body: JSON.stringify(
              requestBody
            ),
          }), { onState: ({ state }) => setSubmissionState(state) });

        const data = await response.json();

        if (!response.ok) {
          const validationMessage =
            Array.isArray(
              data.validationErrors
            )
              ? data.validationErrors.join(
                  " "
                )
              : "";

          throw new Error(
            validationMessage ||
              data.error ||
              `Request failed with status ${response.status}.`
          );
        }

        if (emergencyRequested && !isConfirmedEmergencyResponse(data)) {
          throw new Error("Emergency confirmation response was missing deterministic Critical rule metadata.");
        }

        if (assessmentData.draftId) clearAssessmentDraft(user, assessmentData.draftId);
        setSubmissionState("completed");

        const returnedSummary =
          data.clinicalSummary ||
          data.clinicalReasoning || {
            summary: data.summary,

            keyFindings:
              data.keyFindings ||
              data.keyConcerns,

            suggestedQuestions:
              data.suggestedQuestions,

            historicalContext: data.historicalContext,
            relevantChangesFromPriorAssessments: data.relevantChangesFromPriorAssessments,
            clinicianAttentionPoints: data.clinicianAttentionPoints,

            source:
              data.provider,
          };

        const keyFindings =
          Array.isArray(
            returnedSummary?.keyFindings
          )
            ? returnedSummary.keyFindings
            : Array.isArray(
                  returnedSummary?.keyConcerns
                )
              ? returnedSummary.keyConcerns
              : [];

        setClinicalSummary({
          summary:
            returnedSummary?.summary ||
            "The recorded assessment should be reviewed directly by the nurse.",

          keyFindings,

          suggestedQuestions:
            Array.isArray(
              returnedSummary
                ?.suggestedQuestions
            )
              ? returnedSummary.suggestedQuestions
              : [],

          historicalContext: Array.isArray(returnedSummary?.historicalContext) ? returnedSummary.historicalContext : [],
          relevantChangesFromPriorAssessments: Array.isArray(returnedSummary?.relevantChangesFromPriorAssessments) ? returnedSummary.relevantChangesFromPriorAssessments : [],
          clinicianAttentionPoints: Array.isArray(returnedSummary?.clinicianAttentionPoints) ? returnedSummary.clinicianAttentionPoints : [],

          source:
            returnedSummary?.source ||
            data.provider ||
            "unknown",

          aiAvailable:
            data.aiAvailable === true,

          metadata:
            returnedSummary?.metadata ||
            data.aiMetadata ||
            {},
        });

        sessionStorage.setItem(
          "currentAssessmentDraft",
          JSON.stringify({
            ...assessmentData,
            patient:
              data.patient || patient,
            vitals:
              data.vitals || vitals,
            symptoms:
              data.symptoms || symptoms,
            conversation:
              assessmentData.conversation,
            provisionalWarnings:
              assessmentData.provisionalWarnings,
            conversationMetadata:
              assessmentData.conversationMetadata,
            emergencyInterruption:
              data.emergencyInterruption === true,
            immediateSafety:
              data.immediateSafety || assessmentData.immediateSafety,
            emergencyHandoff:
              data.emergencyHandoff || assessmentData.emergencyHandoff,
            initialComplaintContext:
              data.initialComplaintContext || assessmentData.initialComplaintContext,
            assessmentId:
              data.assessmentId ||
              assessmentData.assessmentId,
            triageResult:
              data.triageResult ||
              frontendTriageResult,
            clinicalReasoning:
              returnedSummary,
          })
        );

        if (data.triageResult) {
          setBackendTriageResult(
            data.triageResult
          );
        }
        setConfirmedHandoff(data.emergencyHandoff || assessmentData.emergencyHandoff || null);
      } catch (requestError) {
        setSubmissionState("failed");
        console.error(
          "Failed to fetch clinical assessment summary:",
          requestError
        );

        setError(requestError.message);

        if (emergencyRequested) {
          setBackendTriageResult(unresolvedEmergencyResult());
          setClinicalSummary({
            summary: "Critical safety interruption remains active. Emergency handoff could not be recorded; immediate professional assessment is still required.",
            keyFindings: [], suggestedQuestions: [], source: "emergency-unconfirmed",
            aiAvailable: false, metadata: { fallbackUsed: true },
          });
          return;
        }
        setClinicalSummary({
          summary:
            "The clinical summary service is temporarily unavailable. Review the recorded vital signs, symptoms, and deterministic safety triggers directly.",

          keyFindings:
            frontendTriageResult?.reasons ||
            [
              "Review the recorded vital signs and reported symptoms directly.",
            ],

          suggestedQuestions: [
            "Can the abnormal vital signs be repeated and confirmed?",
            "When did the reported symptoms begin?",
            "Has the patient's condition changed since arrival?",
          ],

          source:
            "frontend-fallback",

          aiAvailable: false,

          metadata: {
            fallbackUsed: true,
          },
        });
      } finally {
        setLoading(false);
      }
    }

    fetchClinicalSummary();
  }, [
    assessmentData,
    emergencyRequested,
    isPersistedReview,
    frontendTriageResult,
    patient,
    symptoms,
    vitals,
    user,
  ]);

  function getPriorityStyles(priority) {
    switch (
      String(priority || "")
        .trim()
        .toLowerCase()
    ) {
      case "critical":
        return {
          badge:
            "bg-red-600 text-white",
          panel:
            "border-red-200 bg-red-50",
          heading:
            "text-red-900",
          icon:
            "text-red-600",
        };

      case "urgent":
        return {
          badge:
            "bg-amber-500 text-white",
          panel:
            "border-amber-200 bg-amber-50",
          heading:
            "text-amber-900",
          icon:
            "text-amber-600",
        };

      case "moderate":
        return {
          badge:
            "bg-yellow-500 text-white",
          panel:
            "border-yellow-200 bg-yellow-50",
          heading:
            "text-yellow-900",
          icon:
            "text-yellow-600",
        };

      case "low":
      case "routine":
        return {
          badge:
            "bg-emerald-600 text-white",
          panel:
            "border-emerald-200 bg-emerald-50",
          heading:
            "text-emerald-900",
          icon:
            "text-emerald-600",
        };

      default:
        return {
          badge:
            "bg-slate-600 text-white",
          panel:
            "border-slate-200 bg-slate-50",
          heading:
            "text-slate-900",
          icon:
            "text-slate-600",
        };
    }
  }

  function formatClinicalCategory(
    category
  ) {
    const normalized = String(
      category || ""
    )
      .trim()
      .toUpperCase();

    const categoryMap = {
      AIRWAY: "Airway",
      BREATHING: "Breathing",
      CIRCULATION: "Circulation",
      DISABILITY: "Disability",
      EXPOSURE: "Exposure",
      GENERAL_DANGER_SIGNS:
        "General Danger Signs",
      OXYGEN: "Breathing",
      RESPIRATORY: "Breathing",
      "HEART-RATE": "Circulation",
      "BLOOD-PRESSURE": "Circulation",
      TEMPERATURE: "Exposure",
      SYMPTOMS:
        "General Danger Signs",
    };

    return (
      categoryMap[normalized] ||
      category ||
      "Safety Rule"
    );
  }

  function getDocumentationStatus() {
    const source =
      clinicalSummary?.source || "";

    const fallbackUsed =
      clinicalSummary?.metadata
        ?.fallbackUsed === true ||
      source.includes("fallback");

    if (fallbackUsed) {
      return {
        label:
          "Deterministic Fallback",
        className:
          "bg-amber-100 text-amber-800 border-amber-200",
      };
    }

    if (
      clinicalSummary?.aiAvailable ||
      source === "validated-local-ai"
    ) {
      return {
        label:
          "Validated Local AI",
        className:
          "bg-emerald-100 text-emerald-800 border-emerald-200",
      };
    }

    return {
      label:
        "Documentation Support",
      className:
        "bg-slate-100 text-slate-700 border-slate-200",
    };
  }

  const priorityStyles =
    getPriorityStyles(
      finalTriageResult.priority
    );

  const documentationStatus =
    getDocumentationStatus();
  const handoff = confirmedHandoff || assessmentData.emergencyHandoff || null;

  if (
    !loading &&
    Object.keys(patient).length === 0
  ) {
    return (
      <div className="min-h-screen bg-slate-50 p-6">
        <div className="mx-auto max-w-4xl">
          <div className="rounded-2xl border border-red-200 bg-white p-6 shadow-sm">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-1 h-6 w-6 text-red-600" />

              <div>
                <h1 className="text-xl font-bold text-red-800">
                  Assessment data unavailable
                </h1>

                <p className="mt-2 text-red-700">
                  The triage result page did
                  not receive the patient's
                  assessment. Return to the
                  assessment flow and submit
                  it again.
                </p>

                <button
                  type="button"
                  onClick={() =>
                    navigate("/dashboard")
                  }
                  className="mt-5 rounded-lg bg-red-600 px-5 py-2.5 font-semibold text-white transition hover:bg-red-700"
                >
                  Return to Dashboard
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <header className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-blue-700">
                <ShieldCheck className="h-4 w-4" />
                Deterministic triage completed
              </div>

              <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">
                Triage Assessment Result
              </h1>

              <p className="mt-2 text-slate-600">
                Patient:{" "}
                <span className="font-semibold text-slate-800">
                  {patient.patientName ||
                    patient.name ||
                    "N/A"}
                </span>{" "}
                · {patient.age || "N/A"} years
                · {patient.gender || "N/A"}
              </p>
            </div>

            <div className="flex flex-col items-start sm:items-end">
              <ConnectivityIndicator retryPending={submissionState === "retry-pending"} />
              <span className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Assigned priority
              </span>

              <span
                className={`rounded-xl px-5 py-2.5 text-lg font-bold shadow-sm ${priorityStyles.badge}`}
              >
                {finalTriageResult.priority ||
                  "Routine"}
              </span>

              {finalTriageResult.confidence && (
                <span className="mt-2 text-xs text-slate-500">
                  Rule-match strength:{" "}
                  {
                    finalTriageResult.confidence
                  }
                  %
                </span>
              )}
            </div>
          </div>
        </header>

        {emergencyRequested && (
          <section role="status" aria-live="polite" className="rounded-2xl border-2 border-red-500 bg-red-50 p-5 text-red-950 shadow-sm dark:bg-red-950 dark:text-red-50">
            <div className="flex items-start gap-3"><AlertTriangle className="h-7 w-7 shrink-0" /><div>
              <h2 className="text-xl font-black">Emergency Handoff Summary</h2>
              <p className="mt-1 font-semibold">Immediate clinical escalation required. This is not a diagnosis.</p>
              <p className="mt-2 text-sm"><b>Status:</b> {handoff?.status === "initiated" ? "Handoff marked as initiated" : "Handoff required"}</p>
              <p className="text-sm"><b>Server:</b> {handoff?.persistenceStatus === "server_saved" ? "Saved to server" : "Not confirmed by server"}</p>
              <p className="text-sm"><b>Destination:</b> {handoff?.destinationType || "Not recorded"}</p>
              <p className="text-sm"><b>Triggered:</b> {handoff?.triggeredAt || "Not recorded"}</p>
              {handoff?.notes && <p className="mt-2 text-sm"><b>Factual handoff note:</b> {handoff.notes}</p>}
              <p className="mt-3 text-sm font-bold">Contact the designated clinician or emergency pathway now. No external notification is implied by this screen.</p>
            </div></div>
          </section>
        )}

        <section
          className={`rounded-2xl border p-5 shadow-sm ${priorityStyles.panel}`}
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              className={`mt-0.5 h-6 w-6 shrink-0 ${priorityStyles.icon}`}
            />

            <div className="min-w-0 flex-1">
              <h2
                className={`text-lg font-bold ${priorityStyles.heading}`}
              >
                Deterministic Safety Result
              </h2>

              <p className="mt-1 text-sm text-slate-700">
                Priority was assigned only by
                configured safety rules. The AI
                summary cannot change this
                result.
              </p>

              <ul className="mt-4 space-y-2">
                {Array.isArray(
                  finalTriageResult.reasons
                ) &&
                finalTriageResult.reasons
                  .length > 0 ? (
                  finalTriageResult.reasons.map(
                    (reason, index) => (
                      <li
                        key={`${reason}-${index}`}
                        className="flex items-start gap-2 text-sm font-semibold text-slate-800"
                      >
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" />
                        <span>{reason}</span>
                      </li>
                    )
                  )
                ) : (
                  <li className="text-sm text-slate-700">
                    No configured critical,
                    urgent, or moderate rule was
                    triggered.
                  </li>
                )}
              </ul>
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-5 flex items-center gap-3">
            <div className="rounded-xl bg-blue-100 p-2.5">
              <ClipboardCheck className="h-5 w-5 text-blue-700" />
            </div>

            <div>
              <h2 className="text-xl font-bold text-slate-900">
                Triggered Safety Rules
              </h2>

              <p className="text-sm text-slate-500">
                Explainable evidence used by the
                deterministic engine.
              </p>
            </div>
          </div>

          {triggeredRules.length > 0 ? (
            <div className="grid gap-4 md:grid-cols-2">
              {triggeredRules.map(
                (rule, index) => (
                  <article
                    key={
                      rule.id ||
                      `${rule.reason}-${index}`
                    }
                    className="rounded-xl border border-slate-200 bg-slate-50 p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="inline-flex rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-blue-700 ring-1 ring-inset ring-blue-200">
                          {formatClinicalCategory(
                            rule.clinicalCategory ||
                              rule.category
                          )}
                        </span>

                        <h3 className="mt-3 font-bold text-slate-900">
                          {rule.title ||
                            rule.id ||
                            "Safety trigger"}
                        </h3>
                        <p className="mt-1 text-xs font-bold text-slate-600">{rule.id}</p>
                      </div>

                      <span
                        className={`rounded-lg px-2.5 py-1 text-xs font-bold ${getPriorityStyles(
                          rule.priority
                        ).badge}`}
                      >
                        {rule.priority}
                      </span>
                    </div>

                    <p className="mt-3 text-sm text-slate-700">
                      {rule.reason}
                    </p>

                    {rule.observedValue !== undefined && rule.threshold !== undefined && (
                      <p className="mt-2 text-sm font-bold text-slate-800">
                        Observed: {String(rule.observedValue)}{rule.unit || ""} · Rule: {rule.operator} {String(rule.threshold)}{rule.unit || ""}
                      </p>
                    )}

                    {rule.evidence
                      ?.displayValue && (
                      <div className="mt-4 rounded-lg border border-slate-200 bg-white p-3">
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Recorded evidence
                        </p>

                        <p className="mt-1 text-sm font-semibold text-slate-800">
                          {rule.evidence.label}:{" "}
                          {
                            rule.evidence
                              .displayValue
                          }
                        </p>
                      </div>
                    )}

                    {rule.recommendedAction && (
                      <div className="mt-3 flex items-start gap-2 rounded-lg bg-blue-50 p-3 text-sm text-blue-900">
                        <Stethoscope className="mt-0.5 h-4 w-4 shrink-0" />

                        <span>
                          {
                            rule.recommendedAction
                          }
                        </span>
                      </div>
                    )}
                  </article>
                )
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-sm text-slate-600">
              No detailed rule metadata was
              returned. Review the deterministic
              reasons shown above.
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="rounded-xl bg-violet-100 p-2.5">
                <Bot className="h-5 w-5 text-violet-700" />
              </div>

              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  Clinical Assessment Summary
                </h2>

                <p className="text-sm text-slate-500">
                  Documentation assistance based
                  only on recorded assessment
                  data.
                </p>
              </div>
            </div>

            {!loading && (
              <span
                className={`inline-flex w-fit items-center rounded-full border px-3 py-1 text-xs font-semibold ${documentationStatus.className}`}
              >
                {
                  documentationStatus.label
                }
              </span>
            )}
          </div>

          {loading ? (
            <div className="py-10 text-center text-slate-500">
              <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />

              <p className="font-semibold">
                Preparing assessment summary...
              </p>

              <p className="mt-1 text-sm">
                Organizing recorded vital signs
                and confirmed symptoms.
              </p>
            </div>
          ) : (
            <div className="space-y-5 pt-5">
              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="rounded-xl border border-blue-100 bg-blue-50 p-4">
                <div className="mb-2 flex items-center gap-2">
                  <FileText className="h-4 w-4 text-blue-700" />

                  <h3 className="font-semibold text-blue-950">
                    Assessment summary
                  </h3>
                </div>

                <p className="leading-relaxed text-slate-700">
                  {clinicalSummary?.summary ||
                    "No clinical assessment summary was returned."}
                </p>
              </div>

              <div className="grid gap-5 md:grid-cols-2">
                <div className="rounded-xl border border-slate-200 p-4">
                  <div className="mb-3 flex items-center gap-2">
                    <HeartPulse className="h-5 w-5 text-rose-600" />

                    <h3 className="font-bold text-slate-900">
                      Recorded Key Findings
                    </h3>
                  </div>

                  <ul className="space-y-2">
                    {clinicalSummary
                      ?.keyFindings?.length >
                    0 ? (
                      clinicalSummary.keyFindings.map(
                        (item, index) => (
                          <li
                            key={`${item}-${index}`}
                            className="flex items-start gap-2 text-sm text-slate-700"
                          >
                            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                            <span>{item}</span>
                          </li>
                        )
                      )
                    ) : (
                      <li className="text-sm text-slate-500">
                        No additional recorded
                        findings were returned.
                      </li>
                    )}
                  </ul>
                </div>

                <div className="rounded-xl border border-slate-200 p-4">
                  <div className="mb-3 flex items-center gap-2">
                    <Stethoscope className="h-5 w-5 text-blue-600" />

                    <h3 className="font-bold text-slate-900">
                      Questions for Nurse Review
                    </h3>
                  </div>

                  <ul className="space-y-2">
                    {clinicalSummary
                      ?.suggestedQuestions
                      ?.length > 0 ? (
                      clinicalSummary.suggestedQuestions.map(
                        (item, index) => (
                          <li
                            key={`${item}-${index}`}
                            className="flex items-start gap-2 text-sm text-slate-700"
                          >
                            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-700">
                              {index + 1}
                            </span>

                            <span>{item}</span>
                          </li>
                        )
                      )
                    ) : (
                      <li className="text-sm text-slate-500">
                        Repeat abnormal vital
                        signs and confirm symptom
                        onset and progression.
                      </li>
                    )}
                  </ul>
                </div>
              </div>

              {(clinicalSummary?.historicalContext?.length > 0 || clinicalSummary?.relevantChangesFromPriorAssessments?.length > 0) && (
                <div className="grid gap-5 md:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 p-4">
                    <h3 className="font-bold text-slate-900">Relevant Patient History</h3>
                    <ul className="mt-3 space-y-2 text-sm text-slate-700">
                      {clinicalSummary.historicalContext.map((item, index) => <li key={`${item}-${index}`}>• {item}</li>)}
                    </ul>
                  </div>
                  <div className="rounded-xl border border-slate-200 p-4">
                    <h3 className="font-bold text-slate-900">Changes Since Previous Assessment</h3>
                    <ul className="mt-3 space-y-2 text-sm text-slate-700">
                      {clinicalSummary.relevantChangesFromPriorAssessments.map((item, index) => <li key={`${item}-${index}`}>• {item}</li>)}
                    </ul>
                  </div>
                </div>
              )}

              {clinicalSummary?.clinicianAttentionPoints?.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                  <h3 className="font-bold text-amber-950">Clinician Attention Points</h3>
                  <ul className="mt-2 space-y-1 text-sm text-amber-900">
                    {clinicalSummary.clinicianAttentionPoints.map((item, index) => <li key={`${item}-${index}`}>• {item}</li>)}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>

        <section className="flex items-start gap-3 rounded-2xl border border-blue-200 bg-blue-50 p-4">
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />

          <div>
            <h2 className="font-bold text-blue-950">
              Safety notice
            </h2>

            <p className="mt-1 text-sm leading-relaxed text-blue-900">
              AI assists with documentation and
              communication only. It does not
              diagnose, prescribe treatment, or
              assign triage priority. Priority is
              determined solely by the
              deterministic safety engine and
              must be reviewed by a qualified
              healthcare professional.
            </p>
          </div>
        </section>

        <div className="flex justify-end pb-6">
          <button
            type="button"
            onClick={
              () => navigate("/dashboard")
            }
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-6 py-3 font-semibold text-white shadow-sm transition hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
          >
            Return to Dashboard
          </button>
        </div>
      </div>
    </div>
  );
}
