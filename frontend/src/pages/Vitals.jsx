import {
  Activity,
  ArrowLeft,
  ArrowRight,
  HeartPulse,
  Info,
  Thermometer,
} from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { useState } from "react";

function Vitals() {
  const navigate = useNavigate();
  const location = useLocation();

  const patient = location.state?.patient || {};

  const [vitals, setVitals] = useState({
    temperature: "",
    heartRate: "",
    systolic: "",
    diastolic: "",
    oxygen: "",
    respiratoryRate: "",
  });

  const handleChange = (field, value) => {
    setVitals((previous) => ({
      ...previous,
      [field]: value,
    }));
  };

  const handleContinue = () => {
    navigate("/symptom-chat", {
      state: {
        patient,
        vitals,
      },
    });
  };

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
              Record Patient Vitals
            </h1>
          </div>

          <div className="rounded-full bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700">
            Step 2 of 5
          </div>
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

            <div className="h-px w-8 bg-blue-300" />

            {/* Vitals */}
            <div className="flex items-center gap-2 font-semibold text-blue-600">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-100">
                2
              </div>
              Vitals
            </div>

            <div className="hidden h-px w-8 bg-slate-300 sm:block" />

            {/* Symptoms */}
            <div className="hidden items-center gap-2 text-slate-400 sm:flex">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100">
                3
              </div>
              Symptoms
            </div>

            <div className="hidden h-px w-8 bg-slate-300 md:block" />

            {/* Review */}
            <div className="hidden items-center gap-2 text-slate-400 md:flex">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100">
                4
              </div>
              Review
            </div>

            <div className="hidden h-px w-8 bg-slate-300 lg:block" />

            {/* Triage */}
            <div className="hidden items-center gap-2 text-slate-400 lg:flex">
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
        {/* Intro */}
        <div className="mb-8">
          <h2 className="text-2xl font-bold text-slate-900">
            Record Current Vitals
          </h2>

          <p className="mt-2 max-w-2xl text-slate-600">
            Enter the patient's current vital signs before reviewing their
            symptoms.
          </p>
        </div>

        {/* Patient Card */}
        <div className="mb-6 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Patient
              </p>

              <h3 className="mt-1 text-lg font-bold text-slate-900">
                {patient.patientName || "Patient A"}
              </h3>

              <p className="mt-1 text-sm text-slate-500">
                {patient.age || "54"} years •{" "}
                {patient.language || "Gujarati"}
              </p>
            </div>

            <div className="rounded-2xl bg-blue-50 px-4 py-3">
              <p className="text-xs font-medium text-blue-600">
                Initial Complaint
              </p>

              <p className="mt-1 text-sm font-semibold text-blue-900">
                {patient.notes || "No initial complaint recorded"}
              </p>
            </div>
          </div>
        </div>

        {/* Vitals Grid */}
        <div className="grid gap-6 md:grid-cols-2">
          {/* Temperature */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-orange-50">
                <Thermometer className="h-5 w-5 text-orange-600" />
              </div>

              <div>
                <h3 className="font-bold text-slate-900">
                  Temperature
                </h3>

                <p className="text-sm text-slate-500">
                  Body temperature
                </p>
              </div>
            </div>

            <div className="mt-5 flex items-center gap-3">
              <input
                type="number"
                step="0.1"
                placeholder="38.5"
                value={vitals.temperature}
                onChange={(e) =>
                  handleChange("temperature", e.target.value)
                }
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-lg outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />

              <span className="font-semibold text-slate-500">
                °C
              </span>
            </div>
          </div>

          {/* Heart Rate */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-red-50">
                <HeartPulse className="h-5 w-5 text-red-600" />
              </div>

              <div>
                <h3 className="font-bold text-slate-900">
                  Heart Rate
                </h3>

                <p className="text-sm text-slate-500">
                  Beats per minute
                </p>
              </div>
            </div>

            <div className="mt-5 flex items-center gap-3">
              <input
                type="number"
                placeholder="110"
                value={vitals.heartRate}
                onChange={(e) =>
                  handleChange("heartRate", e.target.value)
                }
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-lg outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />

              <span className="font-semibold text-slate-500">
                bpm
              </span>
            </div>
          </div>

          {/* Blood Pressure */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-purple-50">
                <Activity className="h-5 w-5 text-purple-600" />
              </div>

              <div>
                <h3 className="font-bold text-slate-900">
                  Blood Pressure
                </h3>

                <p className="text-sm text-slate-500">
                  Systolic / Diastolic
                </p>
              </div>
            </div>

            <div className="mt-5 flex items-center gap-3">
              <input
                type="number"
                placeholder="100"
                value={vitals.systolic}
                onChange={(e) =>
                  handleChange("systolic", e.target.value)
                }
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-lg outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />

              <span className="text-xl font-bold text-slate-400">
                /
              </span>

              <input
                type="number"
                placeholder="65"
                value={vitals.diastolic}
                onChange={(e) =>
                  handleChange("diastolic", e.target.value)
                }
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-lg outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />

              <span className="font-semibold text-slate-500">
                mmHg
              </span>
            </div>
          </div>

          {/* Oxygen */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-cyan-50">
                <Activity className="h-5 w-5 text-cyan-600" />
              </div>

              <div>
                <h3 className="font-bold text-slate-900">
                  Oxygen Saturation
                </h3>

                <p className="text-sm text-slate-500">
                  SpO₂ level
                </p>
              </div>
            </div>

            <div className="mt-5 flex items-center gap-3">
              <input
                type="number"
                placeholder="96"
                value={vitals.oxygen}
                onChange={(e) =>
                  handleChange("oxygen", e.target.value)
                }
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-lg outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />

              <span className="font-semibold text-slate-500">
                %
              </span>
            </div>
          </div>

          {/* Respiratory Rate */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm md:col-span-2">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-green-50">
                <Activity className="h-5 w-5 text-green-600" />
              </div>

              <div>
                <h3 className="font-bold text-slate-900">
                  Respiratory Rate
                </h3>

                <p className="text-sm text-slate-500">
                  Breaths per minute
                </p>
              </div>
            </div>

            <div className="mt-5 flex max-w-md items-center gap-3">
              <input
                type="number"
                placeholder="22"
                value={vitals.respiratoryRate}
                onChange={(e) =>
                  handleChange("respiratoryRate", e.target.value)
                }
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-lg outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />

              <span className="whitespace-nowrap font-semibold text-slate-500">
                breaths/min
              </span>
            </div>
          </div>
        </div>

        {/* Information */}
        <div className="mt-6 flex gap-4 rounded-3xl border border-blue-100 bg-blue-50 p-6">
          <Info className="h-6 w-6 shrink-0 text-blue-600" />

          <div>
            <h3 className="font-bold text-blue-900">
              Why are vitals collected first?
            </h3>

            <p className="mt-2 text-sm leading-6 text-blue-900/80">
              Vital signs provide an objective snapshot of the patient's
              current condition. These measurements will be reviewed together
              with the patient's symptoms during the next stage.
            </p>
          </div>
        </div>

        {/* Navigation */}
        <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
          <button
            onClick={() =>
              navigate("/assessment", {
                state: {
                  patient,
                },
              })
            }
            className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-6 py-3.5 font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <ArrowLeft className="h-5 w-5" />
            Back to Patient
          </button>

          <button
            onClick={handleContinue}
            className="flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-3.5 font-semibold text-white transition hover:bg-blue-700"
          >
            Continue to Symptoms
            <ArrowRight className="h-5 w-5" />
          </button>
        </div>
      </main>
    </div>
  );
}

export default Vitals;