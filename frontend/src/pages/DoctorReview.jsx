import { useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  HeartPulse,
  Stethoscope,
  UserRound,
} from "lucide-react";
import {
  useLocation,
  useNavigate,
} from "react-router-dom";

import { submitDoctorReview } from "./doctorApi";

const PRIORITIES = [
  "Low",
  "Moderate",
  "Urgent",
  "Critical",
];

const DISPOSITIONS = [
  "Home Care",
  "Observation",
  "Admit",
  "Referral",
  "Emergency Transfer",
];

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

function DoctorReview() {
  const location = useLocation();
  const navigate = useNavigate();
  const assessmentData =
    location.state?.assessmentData ||
    location.state ||
    readAssessmentDraft() ||
    {};
  const patient = assessmentData.patient || {};
  const vitals = assessmentData.vitals || {};
  const symptoms = Array.isArray(
    assessmentData.symptoms
  )
    ? assessmentData.symptoms
    : [];
  const triageResult =
    assessmentData.triageResult || {};
  const clinicalSummary =
    assessmentData.clinicalReasoning || {};
  const deterministicPriority =
    triageResult.priority || "Low";
  const initialFinalPriority =
    PRIORITIES.includes(deterministicPriority)
      ? deterministicPriority
      : "Low";

  const [form, setForm] = useState({
    doctorName: "",
    doctorRegistrationId: "",
    priorityDecision: "accepted",
    finalPriority: initialFinalPriority,
    overrideReason: "",
    disposition: "Observation",
    diagnosis: "",
    treatmentPlan: "",
    doctorNotes: "",
  });
  const [submitting, setSubmitting] =
    useState(false);
  const [error, setError] = useState("");

  function updateField(event) {
    const { name, value } = event.target;
    setForm((current) => ({
      ...current,
      [name]: value,
    }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");

    if (!assessmentData.assessmentId) {
      setError(
        "This assessment has not been saved and cannot be submitted for doctor review."
      );
      return;
    }

    setSubmitting(true);

    try {
      const data = await submitDoctorReview({
        assessmentId:
          assessmentData.assessmentId,
        doctorReview: {
          ...form,
          aiSupportReviewed: true,
          overrideReason:
            form.priorityDecision ===
            "overridden"
              ? form.overrideReason
              : "",
        },
      });

      sessionStorage.setItem(
        "currentAssessmentDraft",
        JSON.stringify(data.assessment)
      );

      navigate("/dashboard");
    } catch (submissionError) {
      setError(
        submissionError.message ||
          "The doctor review could not be saved."
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (!assessmentData.assessmentId) {
    return (
      <div className="min-h-screen bg-slate-50 p-6">
        <div className="mx-auto max-w-3xl rounded-2xl border border-red-200 bg-white p-6 shadow-sm">
          <div className="flex gap-3">
            <AlertTriangle className="h-6 w-6 shrink-0 text-red-600" />
            <div>
              <h1 className="text-xl font-bold text-red-800">
                Assessment unavailable
              </h1>
              <p className="mt-2 text-red-700">
                A saved assessment ID is required before a doctor review can be completed.
              </p>
              <button
                type="button"
                onClick={() => navigate("/dashboard")}
                className="mt-5 rounded-xl bg-red-600 px-5 py-2.5 font-semibold text-white"
              >
                Return to Dashboard
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const inputClass =
    "mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100";

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
          <div>
            <p className="text-sm font-semibold text-blue-600">
              Clinical Workflow
            </p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">
              Doctor Review
            </h1>
          </div>
          <span className="rounded-full bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700">
            Final clinical decision
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        <section className="grid gap-6 lg:grid-cols-2">
          <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3">
              <UserRound className="h-5 w-5 text-blue-600" />
              <h2 className="text-lg font-bold text-slate-900">
                Patient Information
              </h2>
            </div>
            <dl className="mt-5 grid grid-cols-2 gap-4 text-sm">
              <div><dt className="text-slate-500">Name</dt><dd className="mt-1 font-semibold">{patient.patientName || patient.name || "Not recorded"}</dd></div>
              <div><dt className="text-slate-500">Age</dt><dd className="mt-1 font-semibold">{patient.age || "Not recorded"}</dd></div>
              <div><dt className="text-slate-500">Gender</dt><dd className="mt-1 font-semibold">{patient.gender || "Not recorded"}</dd></div>
              <div><dt className="text-slate-500">Language</dt><dd className="mt-1 font-semibold">{patient.language || "Not recorded"}</dd></div>
            </dl>
          </article>

          <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3">
              <HeartPulse className="h-5 w-5 text-rose-600" />
              <h2 className="text-lg font-bold text-slate-900">Vitals</h2>
            </div>
            <dl className="mt-5 grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
              <div><dt className="text-slate-500">Temperature</dt><dd className="mt-1 font-semibold">{vitals.temperature || "--"} °C</dd></div>
              <div><dt className="text-slate-500">Heart rate</dt><dd className="mt-1 font-semibold">{vitals.heartRate || "--"} bpm</dd></div>
              <div><dt className="text-slate-500">Blood pressure</dt><dd className="mt-1 font-semibold">{vitals.systolic || "--"}/{vitals.diastolic || "--"}</dd></div>
              <div><dt className="text-slate-500">SpO₂</dt><dd className="mt-1 font-semibold">{vitals.oxygen || "--"}%</dd></div>
              <div><dt className="text-slate-500">Respiratory rate</dt><dd className="mt-1 font-semibold">{vitals.respiratoryRate || "--"}/min</dd></div>
            </dl>
          </article>
        </section>

        <section className="grid gap-6 lg:grid-cols-2">
          <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3">
              <ClipboardCheck className="h-5 w-5 text-amber-600" />
              <h2 className="text-lg font-bold text-slate-900">Symptoms</h2>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {symptoms.length > 0 ? symptoms.map((symptom, index) => (
                <span key={symptom.id || `${symptom.name}-${index}`} className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-semibold text-slate-700">
                  {symptom.name || symptom.id || "Unknown symptom"}
                </span>
              )) : <p className="text-sm text-slate-500">No symptoms recorded.</p>}
            </div>
          </article>

          <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              <h2 className="text-lg font-bold text-slate-900">Clinical Assessment</h2>
            </div>
            <p className="mt-4 text-sm font-semibold uppercase tracking-wide text-slate-500">Deterministic priority</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">{deterministicPriority}</p>
            <p className="mt-4 text-sm leading-6 text-slate-700">
              {clinicalSummary.summary || "No clinical summary was returned."}
            </p>
          </article>
        </section>

        <form onSubmit={handleSubmit} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
            <Stethoscope className="h-6 w-6 text-blue-600" />
            <div><h2 className="text-xl font-bold text-slate-900">Final Doctor Review</h2><p className="text-sm text-slate-500">Record the qualified clinician's final decision.</p></div>
          </div>

          {error && <div className="mt-5 flex gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"><AlertTriangle className="h-5 w-5 shrink-0" />{error}</div>}

          <div className="mt-6 grid gap-5 md:grid-cols-2">
            <label className="text-sm font-semibold text-slate-700">Doctor Name<input required name="doctorName" value={form.doctorName} onChange={updateField} className={inputClass} /></label>
            <label className="text-sm font-semibold text-slate-700">Registration ID<input name="doctorRegistrationId" value={form.doctorRegistrationId} onChange={updateField} className={inputClass} /></label>
            <label className="text-sm font-semibold text-slate-700">Priority Decision<select name="priorityDecision" value={form.priorityDecision} onChange={updateField} className={inputClass}><option value="accepted">Accept Priority</option><option value="overridden">Override Priority</option></select></label>
            <label className="text-sm font-semibold text-slate-700">Final Priority<select name="finalPriority" value={form.finalPriority} onChange={updateField} disabled={form.priorityDecision === "accepted"} className={`${inputClass} disabled:bg-slate-100`}>{PRIORITIES.map((priority) => <option key={priority}>{priority}</option>)}</select></label>
            {form.priorityDecision === "overridden" && <label className="text-sm font-semibold text-slate-700 md:col-span-2">Override Reason<textarea required name="overrideReason" value={form.overrideReason} onChange={updateField} rows="3" className={inputClass} /></label>}
            <label className="text-sm font-semibold text-slate-700">Disposition<select required name="disposition" value={form.disposition} onChange={updateField} className={inputClass}>{DISPOSITIONS.map((disposition) => <option key={disposition}>{disposition}</option>)}</select></label>
            <label className="text-sm font-semibold text-slate-700">Diagnosis<input name="diagnosis" value={form.diagnosis} onChange={updateField} maxLength="1000" className={inputClass} /></label>
            <label className="text-sm font-semibold text-slate-700 md:col-span-2">Treatment Plan<textarea name="treatmentPlan" value={form.treatmentPlan} onChange={updateField} maxLength="5000" rows="4" className={inputClass} /></label>
            <label className="text-sm font-semibold text-slate-700 md:col-span-2">Doctor Notes<textarea name="doctorNotes" value={form.doctorNotes} onChange={updateField} maxLength="5000" rows="4" className={inputClass} /></label>
          </div>

          <div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
            <button type="button" onClick={() => navigate(-1)} className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 px-5 py-3 font-semibold text-slate-700"><ArrowLeft className="h-4 w-4" />Back</button>
            <button type="submit" disabled={submitting} className="rounded-xl bg-blue-600 px-6 py-3 font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60">{submitting ? "Saving Review..." : "Complete Doctor Review"}</button>
          </div>
        </form>
      </main>
    </div>
  );
}

export default DoctorReview;
