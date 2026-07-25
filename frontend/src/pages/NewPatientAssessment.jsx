import {
  ArrowRight,
  FileText,
  Languages,
  UserRound,
  Users,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useState } from "react";

const languages = [
  "Gujarati",
  "Hindi",
  "English",
  "Marathi",
  "Bengali",
  "Tamil",
];

function NewPatientAssessment() {
  const navigate = useNavigate();

  const [form, setForm] = useState({
    patientName: "",
    age: "",
    gender: "",
    language: "Gujarati",
    notes: "",
  });

  const handleChange = (field, value) => {
    setForm((previous) => ({
      ...previous,
      [field]: value,
    }));
  };

  const continueToVitals = () => {
    navigate("/vitals", {
      state: {
        patient: form,
      },
    });
  };

  return (
    <div className="min-h-screen bg-slate-50 px-6 py-10">
      <div className="mx-auto max-w-5xl rounded-3xl bg-white p-8 shadow-sm">
        {/* Header */}
        <div className="mb-8 flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-600">
            <Users className="h-7 w-7 text-white" />
          </div>

          <div>
            <h1 className="text-3xl font-bold text-slate-900">
              New Patient Assessment
            </h1>

            <p className="mt-1 text-slate-600">
              Enter basic patient details before recording vitals.
            </p>
          </div>
        </div>

        <div className="grid gap-8 lg:grid-cols-[1.1fr_0.9fr]">
          {/* Form */}
          <div className="space-y-5">
            {/* Patient Name */}
            <div>
              <label className="mb-2 block text-sm font-medium text-slate-700">
                Patient Name
              </label>

              <div className="relative">
                <UserRound className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />

                <input
                  type="text"
                  value={form.patientName}
                  onChange={(e) =>
                    handleChange("patientName", e.target.value)
                  }
                  placeholder="Enter patient name"
                  className="w-full rounded-xl border border-slate-300 px-12 py-3 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </div>
            </div>

            {/* Age + Gender */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-2 block text-sm font-medium text-slate-700">
                  Age
                </label>

                <input
                  type="number"
                  value={form.age}
                  onChange={(e) =>
                    handleChange("age", e.target.value)
                  }
                  placeholder="Age"
                  className="w-full rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-slate-700">
                  Gender
                </label>

                <input
                  type="text"
                  value={form.gender}
                  onChange={(e) =>
                    handleChange("gender", e.target.value)
                  }
                  placeholder="Optional"
                  className="w-full rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </div>
            </div>

            {/* Language */}
            <div>
              <label className="mb-2 block text-sm font-medium text-slate-700">
                Patient Language
              </label>

              <div className="relative">
                <Languages className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />

                <select
                  value={form.language}
                  onChange={(e) =>
                    handleChange("language", e.target.value)
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-12 py-3 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                >
                  {languages.map((language) => (
                    <option key={language} value={language}>
                      {language}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Notes */}
            <div>
              <label className="mb-2 block text-sm font-medium text-slate-700">
                Chief Complaint / Initial Notes
              </label>

              <div className="relative">
                <FileText className="pointer-events-none absolute left-4 top-4 h-5 w-5 text-slate-400" />

                <textarea
                  rows="5"
                  value={form.notes}
                  onChange={(e) =>
                    handleChange("notes", e.target.value)
                  }
                  placeholder="Example: Fever for 2 days, weakness, breathing difficulty..."
                  className="w-full rounded-xl border border-slate-300 px-12 py-3 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </div>
            </div>

            {/* Buttons */}
            <div className="flex flex-col gap-3 sm:flex-row">
              <button
                onClick={() => navigate("/dashboard")}
                className="rounded-xl border border-slate-300 bg-white px-6 py-3.5 font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                Back to Dashboard
              </button>

              <button
                onClick={continueToVitals}
                className="flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-3.5 font-semibold text-white transition hover:bg-blue-700"
              >
                Continue to Patient Vitals

                <ArrowRight className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Preview */}
          <div className="rounded-3xl border border-slate-200 bg-slate-50 p-6">
            <h2 className="text-xl font-bold text-slate-900">
              Assessment Preview
            </h2>

            <p className="mt-2 text-sm leading-6 text-slate-600">
              Patient details will be carried through the assessment.
              You will record the patient's vitals first, followed by
              the symptom conversation.
            </p>

            {/* Flow */}
            <div className="mt-6 space-y-3">
              <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-blue-600">
                  Step 1
                </p>

                <p className="mt-1 font-semibold text-blue-900">
                  Patient Details
                </p>
              </div>

              <div className="flex justify-center text-slate-400">
                ↓
              </div>

              <div className="rounded-2xl border border-blue-200 bg-white p-4 shadow-sm">
                <p className="text-xs font-semibold uppercase tracking-wide text-blue-600">
                  Step 2
                </p>

                <p className="mt-1 font-semibold text-slate-900">
                  Patient Vitals
                </p>
              </div>

              <div className="flex justify-center text-slate-400">
                ↓
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Step 3
                </p>

                <p className="mt-1 font-semibold text-slate-900">
                  Symptom Conversation
                </p>
              </div>
            </div>

            {/* Patient Preview */}
            <div className="mt-6 space-y-4">
              <div className="rounded-2xl bg-white p-4 shadow-sm">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Patient
                </p>

                <p className="mt-1 text-lg font-semibold text-slate-900">
                  {form.patientName || "Patient name not entered"}
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-2xl bg-white p-4 shadow-sm">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Age
                  </p>

                  <p className="mt-1 text-lg font-semibold text-slate-900">
                    {form.age || "-"}
                  </p>
                </div>

                <div className="rounded-2xl bg-white p-4 shadow-sm">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Language
                  </p>

                  <p className="mt-1 text-lg font-semibold text-slate-900">
                    {form.language}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl bg-white p-4 shadow-sm">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Initial Notes
                </p>

                <p className="mt-1 text-sm leading-6 text-slate-700">
                  {form.notes || "No symptoms added yet."}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default NewPatientAssessment;