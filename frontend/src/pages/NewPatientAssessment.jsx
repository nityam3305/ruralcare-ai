import {
  ArrowRight,
  FileText,
  Languages,
  UserRound,
  Users,
} from "lucide-react";

import {
  useEffect,
  useState,
} from "react";

import {
  useLocation,
  useNavigate,
} from "react-router-dom";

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

  const [form, setForm] =
    useState({
      patientName: "",
      age: "",
      gender: "",
      language: "Gujarati",
      notes: "",
    });

  const [errors, setErrors] =
    useState({});

  useEffect(() => {
    const existingPatient =
      location.state?.patient ||
      readSavedPatient();

    if (existingPatient) {
      setForm({
        patientName:
          existingPatient.patientName ||
          "",

        age:
          existingPatient.age ??
          "",

        gender:
          existingPatient.gender ||
          "",

        language:
          existingPatient.language ||
          "Gujarati",

        notes:
          existingPatient.notes ||
          "",
      });
    }
  }, [location.state]);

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
      patientName:
        form.patientName.trim(),

      age: Number(form.age),

      gender: form.gender,

      language: form.language,

      notes:
        form.notes.trim(),
    };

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
          patient,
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