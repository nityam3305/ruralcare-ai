import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  HeartPulse,
  Thermometer,
} from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { saveAssessmentDraft } from "../services/assessmentDraft.js";
import ConnectivityIndicator from "../components/ConnectivityIndicator.jsx";
import { useState } from "react";
import { formatClinicalValue } from "../services/uxMessages.js";
import { confirmComplaintFinding, pendingComplaintFindings, rejectComplaintFinding } from "../services/initialComplaint.js";
import { mergeStructuredSymptoms } from "../services/symptomState.js";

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

function NurseVerification() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();

  const assessmentData =
    location.state?.assessmentData ||
    location.state ||
    readAssessmentDraft() ||
    {};

  const patient = assessmentData.patient || {};
  const [symptoms, setSymptoms] = useState(assessmentData.symptoms || []);
  const [initialComplaintContext, setInitialComplaintContext] = useState(assessmentData.initialComplaintContext || null);
  const unmappedFindings = Array.isArray(assessmentData.unmappedFindings)
    ? assessmentData.unmappedFindings
    : [];
  const vitals = assessmentData.vitals || {};
  const committedVitals = assessmentData.committedVitals || assessmentData.vitals || {};

  const handleContinue = () => {
    const updatedAssessment = { ...assessmentData, symptoms, initialComplaintContext };
    if (assessmentData.draftId) saveAssessmentDraft(user, { draftId: assessmentData.draftId, step: "triage-result", assessment: updatedAssessment });
    navigate("/triage-result", {
      state: {
        assessmentData: updatedAssessment,
      },
    });
  };

  function confirmInitialFinding(symptomId) {
    const result = confirmComplaintFinding(initialComplaintContext, symptomId);
    setInitialComplaintContext(result.context);
    if (result.symptom) setSymptoms((current) => mergeStructuredSymptoms(current, [result.symptom], initialComplaintContext.originalText));
  }

  function rejectInitialFinding(symptomId) {
    setInitialComplaintContext((current) => rejectComplaintFinding(current, symptomId));
  }

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Header */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
          <div>
            <p className="text-sm font-semibold text-blue-600">
              Patient Assessment
            </p>

            <h1 className="mt-1 text-xl font-bold text-slate-900">
              Review Patient Information
            </h1>
          </div>

          <div className="rounded-full bg-purple-50 px-4 py-2 text-sm font-semibold text-purple-700">
            Step 4 of 5
          </div>
          <ConnectivityIndicator />
        </div>
      </header>

      {/* Progress */}
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-6 py-4">
          <div className="flex items-center gap-2 text-sm">
            {/* Patient */}
            <div className="flex items-center gap-2 text-green-600">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-green-100 font-bold">
                ✓
              </div>
              Patient
            </div>

            <div className="h-px w-8 bg-green-300" />

            {/* Vitals */}
            <div className="flex items-center gap-2 text-green-600">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-green-100 font-bold">
                ✓
              </div>
              Vitals
            </div>

            <div className="h-px w-8 bg-green-300" />

            {/* Symptoms */}
            <div className="flex items-center gap-2 text-green-600">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-green-100 font-bold">
                ✓
              </div>
              Symptoms
            </div>

            <div className="h-px w-8 bg-blue-300" />

            {/* Review */}
            <div className="flex items-center gap-2 font-semibold text-blue-600">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-100">
                4
              </div>
              Review
            </div>

            <div className="hidden h-px w-8 bg-slate-300 sm:block" />

            {/* Triage */}
            <div className="hidden items-center gap-2 text-slate-400 sm:flex">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100">
                5
              </div>
              Triage
            </div>
          </div>
        </div>
      </div>

      {/* Main */}
      <main className="mx-auto max-w-6xl px-6 py-10">
        <div className="mb-8">
          <h2 className="text-2xl font-bold text-slate-900">
            Review Before Clinical Assessment
          </h2>

          <p className="mt-2 max-w-3xl text-slate-600">
            Review the patient's details, recorded vital signs, and reported
            symptoms before proceeding to the clinical dashboard.
          </p>
        </div>

        {/* Patient */}
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <ClipboardCheck className="h-6 w-6 text-blue-600" />

            <h2 className="text-xl font-bold text-slate-900">
              Patient Information
            </h2>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl bg-slate-50 p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">
                Name
              </p>

              <p className="mt-1 font-semibold text-slate-900">
                {patient.patientName || "Patient A"}
              </p>
            </div>

            <div className="rounded-2xl bg-slate-50 p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">
                Age
              </p>

              <p className="mt-1 font-semibold text-slate-900">
                {patient.age || "54"} years
              </p>
            </div>

            <div className="rounded-2xl bg-slate-50 p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">
                Gender
              </p>

              <p className="mt-1 font-semibold text-slate-900">
                {patient.gender || "Not specified"}
              </p>
            </div>

            <div className="rounded-2xl bg-slate-50 p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">
                Language
              </p>

              <p className="mt-1 font-semibold text-slate-900">
                {patient.language || "Gujarati"}
              </p>
            </div>
          </div>
        </div>

        {/* Vitals */}
        <div className="mt-6 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <HeartPulse className="h-6 w-6 text-red-600" />

            <h2 className="text-xl font-bold text-slate-900">
              Recorded Vitals
            </h2>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-2xl bg-slate-50 p-4">
              <p className="text-xs text-slate-500">
                Temperature
              </p>

              <p className="mt-1 font-bold text-slate-900">
                {vitals.temperature || "Not recorded"} °C
              </p>
            </div>

            <div className="rounded-2xl bg-slate-50 p-4">
              <p className="text-xs text-slate-500">
                Heart Rate
              </p>

              <p className="mt-1 font-bold text-slate-900">
                {vitals.heartRate || "Not recorded"} bpm
              </p>
            </div>

            <div className="rounded-2xl bg-slate-50 p-4">
              <p className="text-xs text-slate-500">
                Blood Pressure
              </p>

              <p className="mt-1 font-bold text-slate-900">
                {vitals.systolic || "--"} /{" "}
                {vitals.diastolic || "--"} mmHg
              </p>
            </div>

            <div className="rounded-2xl bg-slate-50 p-4">
              <p className="text-xs text-slate-500">
                SpO₂
              </p>

              <p className="mt-1 font-bold text-slate-900">
                {vitals.oxygen || "Not recorded"} %
              </p>
            </div>

            <div className="rounded-2xl bg-slate-50 p-4">
              <p className="text-xs text-slate-500">
                Respiratory Rate
              </p>

              <p className="mt-1 font-bold text-slate-900">
                {vitals.respiratoryRate || "Not recorded"} /min
              </p>
            </div>
          </div>
        </div>

        {/* Symptoms */}
        <div className="mt-6 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <AlertCircle className="h-6 w-6 text-orange-500" />

            <h2 className="text-xl font-bold text-slate-900">
              Symptom Chart
            </h2>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {symptoms.length > 0 ? (
              symptoms.map((symptom) => (
                <div
                  key={symptom.name}
                  className="rounded-2xl border border-slate-200 bg-slate-50 p-5"
                >
                  <div className="flex items-center justify-between">
                    <p className="font-semibold text-slate-900">
                      {symptom.name}
                    </p>

                    <CheckCircle2 className="h-5 w-5 text-green-600" />
                  </div>

                  <p className="mt-2 text-sm text-slate-500">
                    AI confidence: {symptom.confidence}
                  </p>

                  <p className="mt-2 text-xs font-semibold text-slate-600">
                    {symptom.present === false ? "Denied" : "Present"}
                    {symptom.evidence?.origin && (
                      <> · {symptom.evidence.origin}/{symptom.evidence.extractionMethod}</>
                    )}
                  </p>

                  {symptom.correctionCount > 0 && (
                    <p className="mt-1 text-xs text-amber-700">
                      {symptom.correctionCount} correction{symptom.correctionCount === 1 ? "" : "s"} recorded
                    </p>
                  )}
                </div>
              ))
            ) : (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5 md:col-span-3">
                <p className="text-slate-600">
                  No symptoms recorded.
                </p>
              </div>
            )}
          </div>

          {patient.notes && (
            <div className="mt-5 rounded-2xl bg-blue-50 p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-blue-600">
                Initial Complaint
              </p>

              <p className="mt-2 text-sm leading-6 text-blue-900">
                {patient.notes}
              </p>
            </div>
          )}

          {pendingComplaintFindings(initialComplaintContext).length > 0 && (
            <div className="mt-5 rounded-2xl border border-blue-200 bg-blue-50 p-5">
              <p className="font-bold text-blue-950">Initial complaint findings awaiting verification</p>
              <p className="mt-1 text-xs text-blue-800">These provisional findings are excluded from triage until confirmed.</p>
              <div className="mt-3 space-y-2">{pendingComplaintFindings(initialComplaintContext).map((finding) => (
                <div key={finding.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white p-3 text-sm">
                  <span><b>{finding.name || finding.id}</b>{finding.duration ? ` · ${formatClinicalValue("duration", finding.duration)}` : " · duration unspecified"}</span>
                  <span className="flex gap-2"><button type="button" onClick={() => confirmInitialFinding(finding.id)} className="rounded-lg bg-blue-700 px-3 py-1.5 font-semibold text-white">Confirm</button><button type="button" onClick={() => rejectInitialFinding(finding.id)} className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold">Reject</button></span>
                </div>
              ))}</div>
            </div>
          )}
        </div>

        {unmappedFindings.length > 0 && (
          <div className="mt-6 rounded-3xl border border-amber-200 bg-amber-50 p-6 shadow-sm">
            <div className="flex items-center gap-3">
              <AlertCircle className="h-6 w-6 text-amber-700" />
              <div>
                <h2 className="text-xl font-bold text-amber-950">
                  Unmapped Patient Findings
                </h2>
                <p className="mt-1 text-sm text-amber-800">
                  Review these patient-reported findings manually. They were not used for deterministic triage.
                </p>
              </div>
            </div>

            <div className="mt-5 grid gap-3 md:grid-cols-2">
              {unmappedFindings.map((finding, index) => (
                <div
                  key={`${finding.category || "finding"}-${index}-${finding.originalText || ""}`}
                  className="rounded-2xl border border-amber-200 bg-white p-4"
                >
                  <p className="font-semibold text-slate-900">
                    {finding.originalText || "Unspecified patient finding"}
                  </p>
                  <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-amber-700">
                    Nurse review only · Not used for triage
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Notice */}
        <div className="mt-6 flex gap-4 rounded-3xl border border-blue-100 bg-blue-50 p-6">
          <Thermometer className="h-6 w-6 shrink-0 text-blue-600" />

          <div>
            <h3 className="font-bold text-blue-900">
              Ready for Clinical Review
            </h3>

            <p className="mt-2 text-sm leading-6 text-blue-900/80">
              The information above combines the patient's details, recorded
              vital signs, and reported symptoms. Proceed to the clinical
              dashboard for triage prioritization.
            </p>
          </div>
        </div>

        {/* Navigation */}
        <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
          <button
            onClick={() =>
              navigate("/clinical-assessment", {
                state: {
                  patient,
                  vitals,
                  committedVitals,
                  symptoms,
                  initialComplaintContext,
                },
              })
            }
            className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-6 py-3.5 font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <ArrowLeft className="h-5 w-5" />
            Back to Symptoms
          </button>

          <button
            onClick={handleContinue}
            className="flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-3.5 font-semibold text-white transition hover:bg-blue-700"
          >
            Open Clinical Dashboard
            <ArrowRight className="h-5 w-5" />
          </button>
        </div>
      </main>
    </div>
  );
}

export default NurseVerification;
