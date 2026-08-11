import {
  ArrowRight,
  FileText,
  Languages,
  Search,
  UserRound,
  Users,
} from "lucide-react";

import { useState } from "react";

import {
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  fetchCompletedAssessmentDetail,
  lookupReturningPatients,
  mergeSelectedPatient,
} from "../services/patientHistory.js";
import { createInitialComplaintContext } from "../services/initialComplaint.js";
import { useAuth } from "../context/AuthContext.jsx";
import { clearAssessmentDraft, createDraftId, loadAssessmentDraft, saveAssessmentDraft } from "../services/assessmentDraft.js";
import ConnectivityIndicator from "../components/ConnectivityIndicator.jsx";

const LANGUAGES = [
  "Gujarati",
  "Hindi",
  "English",
  "Marathi",
  "Bengali",
  "Tamil",
  "Telugu",
  "Kannada",
];

const GENDERS = [
  "Male",
  "Female",
  "Other",
  "Prefer not to say",
];

function readSavedPatient() {
  try {
    return JSON.parse(
      sessionStorage.getItem(
        "currentPatient"
      ) || "null"
    );
  } catch {
    return null;
  }
}

export default function NewPatientAssessment() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();

  const [form, setForm] =
    useState(() => {
      const existingPatient = location.state?.patient || readSavedPatient() || {};
      return {
        patientId: existingPatient.patientId || "",
        patientName: existingPatient.patientName || "",
        age: existingPatient.age ?? "",
        gender: existingPatient.gender || "",
        language: existingPatient.language || "Gujarati",
        notes: existingPatient.notes || "",
        phone: existingPatient.phone || "",
      };
    });

  const [errors, setErrors] =
    useState({});
  const [lookupQuery, setLookupQuery] = useState("");
  const [lookupResults, setLookupResults] = useState([]);
  const [selectedHistory, setSelectedHistory] = useState([]);
  const [lookupStatus, setLookupStatus] = useState({ loading: false, error: "" });
  const [historyDetail, setHistoryDetail] = useState(null);
  const [dirtyFields, setDirtyFields] = useState([]);
  const [recoveredDraft, setRecoveredDraft] = useState(() => loadAssessmentDraft(user));

  function updateField(
    field,
    value
  ) {
    setForm((previous) => ({
      ...previous,
      [field]: value,
    }));

    setErrors((previous) => ({
      ...previous,
      [field]: "",
    }));
    setDirtyFields((previous) => previous.includes(field) ? previous : [...previous, field]);
  }

  async function searchPatients() {
    if (lookupQuery.trim().length < 2) {
      setLookupStatus({ loading: false, error: "Enter at least two characters." });
      return;
    }
    setLookupStatus({ loading: true, error: "" });
    try {
      setLookupResults(await lookupReturningPatients({ query: lookupQuery, limit: 10 }));
      setLookupStatus({ loading: false, error: "" });
    } catch (error) {
      setLookupStatus({ loading: false, error: error.message });
    }
  }

  function selectPatient(result) {
    setForm((previous) => mergeSelectedPatient(previous, result.patient, dirtyFields));
    setSelectedHistory(result.history || []);
    setHistoryDetail(null);
  }

  function continueAsNew() {
    setForm((previous) => ({ ...previous, patientId: "" }));
    setSelectedHistory([]);
    setHistoryDetail(null);
  }

  function resumeDraft() {
    if (!recoveredDraft) return;
    const assessment = recoveredDraft.assessment;
    sessionStorage.setItem("currentPatient", JSON.stringify(assessment.patient || {}));
    sessionStorage.setItem("currentAssessmentDraft", JSON.stringify(assessment));
    const destination = { verification: "/verification", "triage-result": "/triage-result" }[recoveredDraft.step] || "/clinical-assessment";
    navigate(destination, { state: assessment });
  }

  function startFresh() {
    if (recoveredDraft) clearAssessmentDraft(user, recoveredDraft.draftId);
    sessionStorage.removeItem("currentAssessmentDraft");
    sessionStorage.removeItem("currentPatient");
    setRecoveredDraft(null);
    setForm({ patientId: "", patientName: "", age: "", gender: "", language: "Gujarati", notes: "", phone: "" });
    setSelectedHistory([]);
  }

  async function openHistoryDetail(assessmentId) {
    setLookupStatus({ loading: true, error: "" });
    try {
      setHistoryDetail(await fetchCompletedAssessmentDetail(assessmentId));
      setLookupStatus({ loading: false, error: "" });
    } catch (error) {
      setLookupStatus({ loading: false, error: error.message });
    }
  }

  function validate() {
    const nextErrors = {};

    const name =
      form.patientName.trim();

    const age = Number(form.age);

    if (!name) {
      nextErrors.patientName =
        "Patient name is required.";
    }

    if (
      form.age === "" ||
      !Number.isFinite(age) ||
      age < 0 ||
      age > 120
    ) {
      nextErrors.age =
        "Enter an age between 0 and 120.";
    }

    if (!form.gender) {
      nextErrors.gender =
        "Gender is required.";
    }

    if (!form.language) {
      nextErrors.language =
        "Patient language is required.";
    }

    setErrors(nextErrors);

    return (
      Object.keys(nextErrors)
        .length === 0
    );
  }

  function beginAssessment() {
    if (!validate()) {
      return;
    }

    const patient = {
      patientId: form.patientId,
      patientName:
        form.patientName.trim(),

      age: Number(form.age),

      gender: form.gender,

      language: form.language,

      notes:
        form.notes,
      phone: form.phone.trim(),
    };
    const draftId = createDraftId();
    const initialComplaintContext = createInitialComplaintContext({ notes: form.notes, language: form.language });
    const assessmentDraft = { patient, initialComplaintContext, draftId, idempotencyKey: draftId };

    saveAssessmentDraft(user, { draftId, step: "clinical-assessment", assessment: assessmentDraft });

    sessionStorage.setItem(
      "currentPatient",
      JSON.stringify(patient)
    );

    sessionStorage.removeItem(
      "currentAssessmentDraft"
    );

    navigate(
      "/clinical-assessment",
      {
        state: {
          ...assessmentDraft,
        },
      }
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-5xl rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <header className="mb-8 flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-600">
            <Users className="h-7 w-7 text-white" />
          </div>

          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-blue-600">
              Step 1 of 4
            </p>

            <h1 className="text-3xl font-bold text-slate-900">
              New Patient Assessment
            </h1>

            <p className="mt-1 text-slate-600">
              Register the patient before beginning the combined clinical assessment.
            </p>
          </div>
        </header>

        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <ConnectivityIndicator />
          {recoveredDraft && <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
            <span>An unfinished assessment from {new Date(recoveredDraft.updatedAt).toLocaleString()} is available.</span>
            <button type="button" onClick={resumeDraft} className="rounded-lg bg-amber-700 px-3 py-1.5 font-semibold text-white">Resume</button>
            <button type="button" onClick={startFresh} className="rounded-lg border border-amber-400 bg-white px-3 py-1.5 font-semibold">Start Fresh</button>
          </div>}
        </div>

        <section className="mb-8 rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <h2 className="font-bold text-slate-900">Find existing patient</h2>
          <p className="mt-1 text-sm text-slate-600">Search this hospital by patient ID, phone, or name. Confirm the patient ID before selection.</p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input value={lookupQuery} onChange={(event) => setLookupQuery(event.target.value)} onKeyDown={(event) => event.key === "Enter" && searchPatients()} placeholder="Patient ID, phone, or name" className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5" />
            <button type="button" onClick={searchPatients} disabled={lookupStatus.loading} className="flex items-center justify-center gap-2 rounded-xl bg-slate-800 px-4 py-2.5 font-semibold text-white disabled:opacity-60">
              <Search className="h-4 w-4" /> {lookupStatus.loading ? "Searching..." : "Search"}
            </button>
            <button type="button" onClick={continueAsNew} className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 font-semibold text-slate-700">Continue as new/unregistered</button>
          </div>
          {lookupStatus.error && <p className="mt-2 text-sm text-red-600">{lookupStatus.error}</p>}
          {lookupResults.length > 0 && (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {lookupResults.map((result) => (
                <button key={result.patient.patientId} type="button" onClick={() => selectPatient(result)} className="rounded-xl border border-slate-200 bg-white p-3 text-left hover:border-blue-400">
                  <span className="block font-semibold text-slate-900">{result.patient.patientName}</span>
                  <span className="block text-xs text-slate-500">{result.patient.patientId} · {result.patient.phone || "No phone recorded"} · {result.history.length} completed</span>
                </button>
              ))}
            </div>
          )}
          {form.patientId && <p className="mt-3 text-sm font-semibold text-blue-700">Linked patient: {form.patientId}</p>}
        </section>

        <div className="grid gap-8 lg:grid-cols-[1.1fr_0.9fr]">
          <section className="space-y-5">
            <div>
              <label className="mb-2 block text-sm font-semibold text-slate-700">
                Patient Name
              </label>

              <div className="relative">
                <UserRound className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />

                <input
                  type="text"
                  value={
                    form.patientName
                  }
                  onChange={(event) =>
                    updateField(
                      "patientName",
                      event.target.value
                    )
                  }
                  placeholder="Enter patient name"
                  className="w-full rounded-xl border border-slate-300 py-3 pl-12 pr-4 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </div>

              {errors.patientName && (
                <p className="mt-1 text-sm text-red-600">
                  {
                    errors.patientName
                  }
                </p>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-2 block text-sm font-semibold text-slate-700">
                  Age
                </label>

                <input
                  type="number"
                  min="0"
                  max="120"
                  value={form.age}
                  onChange={(event) =>
                    updateField(
                      "age",
                      event.target.value
                    )
                  }
                  placeholder="Age"
                  className="w-full rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />

                {errors.age && (
                  <p className="mt-1 text-sm text-red-600">
                    {errors.age}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-2 block text-sm font-semibold text-slate-700">
                  Gender
                </label>

                <select
                  value={form.gender}
                  onChange={(event) =>
                    updateField(
                      "gender",
                      event.target.value
                    )
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                >
                  <option value="">
                    Select gender
                  </option>

                  {GENDERS.map(
                    (gender) => (
                      <option
                        key={gender}
                        value={gender}
                      >
                        {gender}
                      </option>
                    )
                  )}
                </select>

                {errors.gender && (
                  <p className="mt-1 text-sm text-red-600">
                    {errors.gender}
                  </p>
                )}
              </div>
            </div>

            <div>
              <label className="mb-2 block text-sm font-semibold text-slate-700">Phone (optional)</label>
              <input type="tel" value={form.phone} onChange={(event) => updateField("phone", event.target.value)} placeholder="Phone number for future lookup" className="w-full rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100" />
            </div>

            <div>
              <label className="mb-2 block text-sm font-semibold text-slate-700">
                Preferred Language
              </label>

              <div className="relative">
                <Languages className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />

                <select
                  value={form.language}
                  onChange={(event) =>
                    updateField(
                      "language",
                      event.target.value
                    )
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white py-3 pl-12 pr-4 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                >
                  {LANGUAGES.map(
                    (language) => (
                      <option
                        key={language}
                        value={language}
                      >
                        {language}
                      </option>
                    )
                  )}
                </select>
              </div>

              {errors.language && (
                <p className="mt-1 text-sm text-red-600">
                  {errors.language}
                </p>
              )}
            </div>

            <div>
              <label className="mb-2 block text-sm font-semibold text-slate-700">
                Initial Complaint or Notes
              </label>

              <div className="relative">
                <FileText className="pointer-events-none absolute left-4 top-4 h-5 w-5 text-slate-400" />

                <textarea
                  rows={5}
                  value={form.notes}
                  maxLength={2000}
                  onChange={(event) =>
                    updateField(
                      "notes",
                      event.target.value
                    )
                  }
                  placeholder="Optional initial complaint or observations..."
                  className="w-full rounded-xl border border-slate-300 py-3 pl-12 pr-4 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </div>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() =>
                  navigate(
                    "/dashboard"
                  )
                }
                className="rounded-xl border border-slate-300 bg-white px-6 py-3.5 font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                Back to Dashboard
              </button>

              <button
                type="button"
                onClick={
                  beginAssessment
                }
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-3.5 font-semibold text-white transition hover:bg-blue-700"
              >
                Begin Clinical Assessment

                <ArrowRight className="h-5 w-5" />
              </button>
            </div>
          </section>

          <aside className="rounded-3xl border border-slate-200 bg-slate-50 p-6">
            {selectedHistory.length > 0 && (
              <section className="mb-6">
                <h2 className="text-xl font-bold text-slate-900">Previous Assessments</h2>
                <div className="mt-3 space-y-3">
                  {selectedHistory.map((item) => (
                    <article key={item.assessmentId} className="rounded-xl border border-slate-200 bg-white p-3 text-sm">
                      <p className="font-semibold text-slate-900">{item.finalPriority || "Priority unavailable"} · {item.completedAt ? new Date(item.completedAt).toLocaleString() : "Date unavailable"}</p>
                      <p className="mt-1 text-slate-600">{item.symptoms.map((symptom) => symptom.name || symptom.id).join(", ") || "No presenting symptoms recorded"}</p>
                      <p className="mt-1 text-slate-500">Disposition: {item.doctorReview?.disposition || "Not recorded"}</p>
                      <button type="button" onClick={() => openHistoryDetail(item.assessmentId)} className="mt-2 font-semibold text-blue-700 hover:underline">View read-only detail</button>
                    </article>
                  ))}
                </div>
                {historyDetail && (
                  <div className="mt-3 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-slate-700">
                    <p className="font-bold">{historyDetail.assessmentId}</p>
                    <p>Vitals: {Object.entries(historyDetail.vitals || {}).filter(([, value]) => value !== null && value !== "").map(([key, value]) => `${key} ${value}`).join(", ") || "None recorded"}</p>
                    <p>Doctor review: {historyDetail.doctorReview?.notes || historyDetail.doctorReview?.disposition || "Not recorded"}</p>
                  </div>
                )}
              </section>
            )}
            <h2 className="text-xl font-bold text-slate-900">
              Unified Clinical Workflow
            </h2>

            <p className="mt-2 text-sm leading-6 text-slate-600">
              The nurse records vital signs while conducting the multilingual symptom conversation from one workspace.
            </p>

            <div className="mt-6 space-y-3">
              {[
                {
                  number: "1",
                  title:
                    "Patient Registration",
                  description:
                    "Record identity, language, and initial notes.",
                },

                {
                  number: "2",
                  title:
                    "Clinical Assessment",
                  description:
                    "Capture vitals, voice responses, translations, and symptoms.",
                },

                {
                  number: "3",
                  title:
                    "Nurse Verification",
                  description:
                    "Confirm all measurements and AI-extracted symptoms.",
                },

                {
                  number: "4",
                  title:
                    "Triage Review",
                  description:
                    "Rules prioritize the patient while local AI provides support.",
                },
              ].map((step) => (
                <article
                  key={step.number}
                  className="rounded-2xl border border-slate-200 bg-white p-4"
                >
                  <div className="flex gap-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-100 font-bold text-blue-700">
                      {step.number}
                    </div>

                    <div>
                      <p className="font-semibold text-slate-900">
                        {step.title}
                      </p>

                      <p className="mt-1 text-sm leading-5 text-slate-500">
                        {
                          step.description
                        }
                      </p>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            <div className="mt-6 rounded-2xl border border-blue-100 bg-blue-50 p-4 text-sm leading-6 text-blue-900">
              <strong>
                Safety principle:
              </strong>{" "}
              The local AI cannot assign or override the deterministic triage priority.
            </div>
          </aside>
        </div>
      </div>
    </main>
  );
}
