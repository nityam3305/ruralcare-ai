import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  HeartPulse,
  ShieldCheck,
  Thermometer,
} from "lucide-react";

import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { calculateTriage } from "../utils/triageEngine";
import { generateClinicalReasoning } from "../services/clinicalReasoning";

function TriageResult() {
  const navigate = useNavigate();
  const location = useLocation();

  // -----------------------------------------
  // PATIENT DATA
  // -----------------------------------------

  const patient = location.state?.patient || {};
  const symptoms = location.state?.symptoms || [];
  const vitals = location.state?.vitals || {};

  // -----------------------------------------
  // DETERMINISTIC TRIAGE ENGINE
  // -----------------------------------------

  const triageResult = calculateTriage({
    symptoms,
    vitals,
  });

  const priority = triageResult.priority;

  const priorityReasons =
    triageResult.reasons || [];

  // -----------------------------------------
  // CLINICAL REASONING STATE
  // -----------------------------------------

  const [clinicalReasoning, setClinicalReasoning] =
    useState({
      summary:
        "Loading clinical reasoning...",

      keyConcerns: [],

      suggestedQuestions: [],

      disclaimer:
        "This clinical reasoning support is not a diagnosis and must not replace assessment or decision-making by a qualified healthcare professional.",
    });

  const [reasoningLoading, setReasoningLoading] =
    useState(true);

  // -----------------------------------------
  // REQUEST CLINICAL REASONING
  // -----------------------------------------

  useEffect(() => {
    let isMounted = true;

    async function loadClinicalReasoning() {
      setReasoningLoading(true);

      const result =
        await generateClinicalReasoning({
          patient,
          symptoms,
          vitals,
          triageResult,
        });

      if (isMounted) {
        setClinicalReasoning(result);
        setReasoningLoading(false);
      }
    }

    loadClinicalReasoning();

    return () => {
      isMounted = false;
    };
  }, []);

  // -----------------------------------------
  // PRIORITY CONFIGURATION
  // -----------------------------------------

  const priorityConfig = {
    Critical: {
      label: "Critical",
      description:
        "Immediate clinical evaluation recommended.",
      bg: "bg-red-50",
      border: "border-red-200",
      text: "text-red-700",
      icon: "text-red-600",
    },

    Urgent: {
      label: "Urgent",
      description:
        "Prioritize clinician assessment.",
      bg: "bg-orange-50",
      border: "border-orange-200",
      text: "text-orange-700",
      icon: "text-orange-600",
    },

    Moderate: {
      label: "Moderate",
      description:
        "Clinical assessment recommended.",
      bg: "bg-yellow-50",
      border: "border-yellow-200",
      text: "text-yellow-700",
      icon: "text-yellow-600",
    },

    Low: {
      label: "Low",
      description:
        "Routine clinical assessment.",
      bg: "bg-green-50",
      border: "border-green-200",
      text: "text-green-700",
      icon: "text-green-600",
    },
  };

  const config =
    priorityConfig[priority] ||
    priorityConfig.Moderate;

  return (
    <div className="min-h-screen bg-slate-50 px-6 py-10">
      <div className="mx-auto max-w-6xl">

        {/* ----------------------------------------- */}
        {/* HEADER */}
        {/* ----------------------------------------- */}

        <div className="mb-8">
          <p className="text-sm font-medium text-blue-600">
            Clinical Dashboard
          </p>

          <h1 className="mt-2 text-3xl font-bold text-slate-900">
            Patient Clinical Assessment
          </h1>

          <p className="mt-2 text-slate-600">
            Review the collected patient information and triage priority.
          </p>
        </div>

        {/* ----------------------------------------- */}
        {/* PATIENT INFORMATION */}
        {/* ----------------------------------------- */}

        <div className="mb-6 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">

            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Patient
              </p>

              <h2 className="mt-1 text-xl font-bold text-slate-900">
                {patient.patientName || "Patient A"}
              </h2>

              <p className="mt-1 text-sm text-slate-500">
                Age {patient.age || "Not recorded"} •{" "}
                {patient.gender || "Gender not specified"} •{" "}
                {patient.language || "Language not specified"}
              </p>
            </div>

            <div className="rounded-2xl bg-blue-50 px-5 py-4">
              <p className="text-xs font-medium uppercase tracking-wide text-blue-600">
                Symptoms Recorded
              </p>

              <p className="mt-1 font-bold text-blue-900">
                {symptoms.length}
              </p>
            </div>

          </div>
        </div>

        {/* ----------------------------------------- */}
        {/* PRIORITY */}
        {/* ----------------------------------------- */}

        <div
          className={`rounded-3xl border ${config.border} ${config.bg} p-8`}
        >
          <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">

            <div className="flex items-center gap-5">

              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white shadow-sm">
                <AlertTriangle
                  className={`h-8 w-8 ${config.icon}`}
                />
              </div>

              <div>
                <p className="text-sm font-medium text-slate-600">
                  Recommended Priority
                </p>

                <h2
                  className={`mt-1 text-4xl font-bold ${config.text}`}
                >
                  {config.label}
                </h2>

                <p className="mt-2 font-medium text-slate-700">
                  {config.description}
                </p>
              </div>

            </div>

          </div>
        </div>

        {/* ----------------------------------------- */}
        {/* VITALS */}
        {/* ----------------------------------------- */}

        <div className="mt-6 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">

          <div className="flex items-center gap-3">
            <HeartPulse className="h-5 w-5 text-blue-600" />

            <h2 className="text-xl font-bold text-slate-900">
              Patient Vitals
            </h2>
          </div>

          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">

            <div className="rounded-2xl bg-slate-50 p-4">
              <p className="text-xs text-slate-500">
                Temperature
              </p>

              <p className="mt-1 text-lg font-bold text-slate-900">
                {vitals.temperature || "Not recorded"} °C
              </p>
            </div>

            <div className="rounded-2xl bg-slate-50 p-4">
              <p className="text-xs text-slate-500">
                Heart Rate
              </p>

              <p className="mt-1 text-lg font-bold text-slate-900">
                {vitals.heartRate || "Not recorded"} bpm
              </p>
            </div>

            <div className="rounded-2xl bg-slate-50 p-4">
              <p className="text-xs text-slate-500">
                Blood Pressure
              </p>

              <p className="mt-1 text-lg font-bold text-slate-900">
                {vitals.systolic || "--"} /{" "}
                {vitals.diastolic || "--"}
              </p>
            </div>

            <div className="rounded-2xl bg-slate-50 p-4">
              <p className="text-xs text-slate-500">
                Oxygen Saturation
              </p>

              <p className="mt-1 text-lg font-bold text-slate-900">
                {vitals.oxygen || "Not recorded"} %
              </p>
            </div>

            <div className="rounded-2xl bg-slate-50 p-4">
              <p className="text-xs text-slate-500">
                Respiratory Rate
              </p>

              <p className="mt-1 text-lg font-bold text-slate-900">
                {vitals.respiratoryRate || "Not recorded"} /min
              </p>
            </div>

          </div>
        </div>

        {/* ----------------------------------------- */}
        {/* SYMPTOMS + PRIORITY REASONS */}
        {/* ----------------------------------------- */}

        <div className="mt-6 grid gap-6 lg:grid-cols-2">

          {/* Symptoms */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">

            <div className="flex items-center gap-3">
              <ClipboardList className="h-5 w-5 text-blue-600" />

              <h2 className="text-xl font-bold text-slate-900">
                Symptom Summary
              </h2>
            </div>

            <div className="mt-5 space-y-3">

              {symptoms.length > 0 ? (
                symptoms.map((symptom, index) => (
                  <div
                    key={`${symptom.name}-${index}`}
                    className="flex items-center justify-between rounded-2xl bg-slate-50 p-4"
                  >
                    <span className="font-medium text-slate-700">
                      {symptom.name}
                    </span>

                    <span className="text-sm font-semibold text-green-600">
                      {symptom.confidence || "Verified"}
                    </span>
                  </div>
                ))
              ) : (
                <div className="rounded-2xl bg-slate-50 p-4 text-slate-500">
                  No symptoms recorded.
                </div>
              )}

            </div>
          </div>

          {/* Priority Reasons */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">

            <div className="flex items-center gap-3">
              <Thermometer className="h-5 w-5 text-orange-600" />

              <h2 className="text-xl font-bold text-slate-900">
                Priority Reasons
              </h2>
            </div>

            <div className="mt-5 space-y-3">

              {priorityReasons.length > 0 ? (
                priorityReasons.map((reason, index) => (
                  <div
                    key={`${reason}-${index}`}
                    className="flex gap-3 rounded-2xl border border-slate-200 p-4"
                  >
                    <CheckCircle2
                      className={`h-5 w-5 shrink-0 ${config.icon}`}
                    />

                    <p className="text-sm leading-6 text-slate-700">
                      {reason}
                    </p>
                  </div>
                ))
              ) : (
                <div className="rounded-2xl border border-slate-200 p-4">
                  <p className="text-sm text-slate-600">
                    No priority reasons were generated.
                  </p>
                </div>
              )}

            </div>
          </div>

        </div>

        {/* ----------------------------------------- */}
        {/* CLINICAL REASONING */}
        {/* ----------------------------------------- */}

        <div className="mt-6 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">

          <div className="flex items-center gap-3">
            <ShieldCheck className="h-5 w-5 text-blue-600" />

            <h2 className="text-xl font-bold text-slate-900">
              Clinical Reasoning Support
            </h2>
          </div>

          {reasoningLoading ? (

            <div className="mt-5 rounded-2xl bg-slate-50 p-6">
              <p className="text-sm text-slate-600">
                Connecting to clinical reasoning service...
              </p>
            </div>

          ) : (

            <>
              {/* Summary */}

              <div className="mt-5 rounded-2xl bg-blue-50 p-5">
                <p className="text-sm leading-6 text-blue-900">
                  {clinicalReasoning.summary}
                </p>
              </div>

              {/* Key Concerns */}

              <div className="mt-6">
                <h3 className="font-semibold text-slate-900">
                  Key Concerns
                </h3>

                <div className="mt-3 space-y-3">

                  {clinicalReasoning.keyConcerns.length > 0 ? (
                    clinicalReasoning.keyConcerns.map(
                      (concern, index) => (
                        <div
                          key={`${concern}-${index}`}
                          className="flex gap-3 rounded-2xl border border-slate-200 p-4"
                        >
                          <AlertTriangle
                            className={`h-5 w-5 shrink-0 ${config.icon}`}
                          />

                          <p className="text-sm leading-6 text-slate-700">
                            {concern}
                          </p>
                        </div>
                      )
                    )
                  ) : (
                    <p className="text-sm text-slate-500">
                      No additional concerns were generated.
                    </p>
                  )}

                </div>
              </div>

              {/* Suggested Questions */}

              <div className="mt-6">
                <h3 className="font-semibold text-slate-900">
                  Suggested Questions for Nurse Review
                </h3>

                <div className="mt-3 space-y-3">

                  {clinicalReasoning.suggestedQuestions.length > 0 ? (
                    clinicalReasoning.suggestedQuestions.map(
                      (question, index) => (
                        <div
                          key={`${question}-${index}`}
                          className="flex gap-3 rounded-2xl bg-slate-50 p-4"
                        >
                          <ClipboardList className="h-5 w-5 shrink-0 text-blue-600" />

                          <p className="text-sm leading-6 text-slate-700">
                            {question}
                          </p>
                        </div>
                      )
                    )
                  ) : (
                    <p className="text-sm text-slate-500">
                      No suggested questions available.
                    </p>
                  )}

                </div>
              </div>
            </>

          )}

        </div>

        {/* ----------------------------------------- */}
        {/* SAFETY NOTICE */}
        {/* ----------------------------------------- */}

        <div className="mt-6 rounded-3xl border border-blue-100 bg-blue-50 p-6">

          <div className="flex gap-4">

            <ShieldCheck className="h-6 w-6 shrink-0 text-blue-600" />

            <div>

              <h2 className="font-bold text-blue-900">
                Important: AI Triage Support Only
              </h2>

              <p className="mt-2 max-w-3xl text-sm leading-6 text-blue-900/80">
                This result is a prioritization aid and is not a diagnosis.
                Clinical reasoning support is provided to assist healthcare
                professionals and must not replace professional assessment
                or decision-making.
              </p>

              <p className="mt-3 max-w-3xl text-sm leading-6 text-blue-900/80">
                {clinicalReasoning.disclaimer}
              </p>

            </div>

          </div>
        </div>

        {/* ----------------------------------------- */}
        {/* NAVIGATION */}
        {/* ----------------------------------------- */}

        <div className="mt-8 flex flex-col gap-3 sm:flex-row">

          <button
            onClick={() =>
              navigate("/verification", {
                state: {
                  patient,
                  symptoms,
                  vitals,
                },
              })
            }
            className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-6 py-3.5 font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <ArrowLeft className="h-5 w-5" />
            Back to Review
          </button>

        </div>

      </div>
    </div>
  );
}

export default TriageResult;