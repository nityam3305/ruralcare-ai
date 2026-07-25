import {
  ArrowLeft,
  ArrowRight,
  Bot,
  CheckCircle2,
  Mic,
  Send,
  UserRound,
} from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";

function SymptomChat() {
  const navigate = useNavigate();
  const location = useLocation();

  const patient = location.state?.patient || {};
  const vitals = location.state?.vitals || {};

  const symptoms = [
    {
      name: "Fever",
      confidence: "95% confidence",
    },
    {
      name: "Weakness",
      confidence: "91% confidence",
    },
    {
      name: "Breathing difficulty",
      confidence: "70% — Verify",
    },
  ];

  const handleContinue = () => {
    navigate("/verification", {
      state: {
        patient,
        vitals,
        symptoms,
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
              Symptom Conversation
            </h1>
          </div>

          <div className="flex items-center gap-2 rounded-full bg-green-50 px-4 py-2 text-sm font-semibold text-green-700">
            <CheckCircle2 className="h-4 w-4" />
            Session Active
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

            <div className="h-px w-8 bg-green-300" />

            {/* Vitals */}
            <div className="flex items-center gap-2 text-green-600">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-green-100 font-bold">
                ✓
              </div>
              Vitals
            </div>

            <div className="h-px w-8 bg-blue-300" />

            {/* Symptoms */}
            <div className="flex items-center gap-2 font-semibold text-blue-600">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-100">
                3
              </div>
              Symptoms
            </div>

            <div className="hidden h-px w-8 bg-slate-300 sm:block" />

            {/* Review */}
            <div className="hidden items-center gap-2 text-slate-400 sm:flex">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100">
                4
              </div>
              Review
            </div>

            <div className="hidden h-px w-8 bg-slate-300 md:block" />

            {/* Triage */}
            <div className="hidden items-center gap-2 text-slate-400 md:flex">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100">
                5
              </div>
              Triage
            </div>
          </div>
        </div>
      </div>

      {/* Main */}
      <main className="mx-auto grid max-w-6xl gap-6 px-6 py-8 lg:grid-cols-[1fr_320px]">
        {/* Chat */}
        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          {/* Chat Header */}
          <div className="border-b border-slate-200 p-6">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-100">
                <Bot className="h-6 w-6 text-blue-600" />
              </div>

              <div>
                <h2 className="font-bold text-slate-900">
                  AI Symptom Assistant
                </h2>

                <p className="text-sm text-slate-500">
                  Speaking with patient in{" "}
                  {patient.language || "Gujarati"}
                </p>
              </div>
            </div>
          </div>

          {/* Messages */}
          <div className="min-h-[500px] space-y-6 bg-slate-50 p-6">
            {/* AI Message */}
            <div className="flex gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-100">
                <Bot className="h-5 w-5 text-blue-600" />
              </div>

              <div className="max-w-xl rounded-2xl rounded-tl-none bg-white p-4 shadow-sm">
                <p className="text-sm font-medium text-slate-900">
                  તમને શું તકલીફ થઈ રહી છે?
                </p>

                <p className="mt-2 text-xs text-slate-500">
                  What symptoms are you experiencing?
                </p>
              </div>
            </div>

            {/* Patient Message */}
            <div className="flex justify-end gap-3">
              <div className="max-w-xl rounded-2xl rounded-tr-none bg-blue-600 p-4 text-white shadow-sm">
                <p className="text-sm">
                  મને બે દિવસથી તાવ છે અને ખૂબ નબળાઈ લાગે છે.
                </p>

                <p className="mt-2 text-xs text-blue-100">
                  I have had a fever for two days and feel very weak.
                </p>
              </div>

              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-200">
                <UserRound className="h-5 w-5 text-slate-600" />
              </div>
            </div>

            {/* AI Follow-up */}
            <div className="flex gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-100">
                <Bot className="h-5 w-5 text-blue-600" />
              </div>

              <div className="max-w-xl rounded-2xl rounded-tl-none bg-white p-4 shadow-sm">
                <p className="text-sm font-medium text-slate-900">
                  શું તમને શ્વાસ લેવામાં તકલીફ થાય છે?
                </p>

                <p className="mt-2 text-xs text-slate-500">
                  Are you having difficulty breathing?
                </p>
              </div>
            </div>

            {/* Patient Answer */}
            <div className="flex justify-end gap-3">
              <div className="max-w-xl rounded-2xl rounded-tr-none bg-blue-600 p-4 text-white shadow-sm">
                <p className="text-sm">
                  હા, થોડો શ્વાસ ચડે છે.
                </p>

                <p className="mt-2 text-xs text-blue-100">
                  Yes, I have some difficulty breathing.
                </p>
              </div>

              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-200">
                <UserRound className="h-5 w-5 text-slate-600" />
              </div>
            </div>

            {/* AI Understanding */}
            <div className="flex gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-100">
                <Bot className="h-5 w-5 text-blue-600" />
              </div>

              <div className="max-w-xl rounded-2xl rounded-tl-none bg-white p-4 shadow-sm">
                <p className="text-sm font-medium text-slate-900">
                  Thank you. I have recorded your symptoms.
                </p>

                <div className="mt-4 space-y-2">
                  {symptoms.map((symptom) => (
                    <div
                      key={symptom.name}
                      className="flex items-center justify-between rounded-xl bg-slate-50 p-3"
                    >
                      <span className="text-sm text-slate-700">
                        {symptom.name}
                      </span>

                      <span className="text-xs font-semibold text-green-600">
                        {symptom.confidence}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Input */}
          <div className="border-t border-slate-200 bg-white p-5">
            <div className="flex gap-3">
              <button className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-slate-300 text-slate-600 transition hover:bg-slate-50">
                <Mic className="h-5 w-5" />
              </button>

              <input
                type="text"
                placeholder="Type or speak the patient's response..."
                className="min-w-0 flex-1 rounded-xl border border-slate-300 px-4 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />

              <button className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white transition hover:bg-blue-700">
                <Send className="h-5 w-5" />
              </button>
            </div>
          </div>
        </section>

        {/* Side Panel */}
        <aside className="space-y-6">
          {/* Patient */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <h3 className="font-bold text-slate-900">
              Patient
            </h3>

            <div className="mt-4 space-y-4">
              <div>
                <p className="text-xs text-slate-500">
                  Name
                </p>

                <p className="mt-1 font-semibold text-slate-900">
                  {patient.patientName || "Patient A"}
                </p>
              </div>

              <div>
                <p className="text-xs text-slate-500">
                  Age
                </p>

                <p className="mt-1 font-semibold text-slate-900">
                  {patient.age || "54"} years
                </p>
              </div>

              <div>
                <p className="text-xs text-slate-500">
                  Language
                </p>

                <p className="mt-1 font-semibold text-slate-900">
                  {patient.language || "Gujarati"}
                </p>
              </div>
            </div>
          </div>

          {/* Vitals Summary */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <h3 className="font-bold text-slate-900">
              Recorded Vitals
            </h3>

            <div className="mt-4 space-y-3 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">
                  Temperature
                </span>

                <span className="font-semibold text-slate-900">
                  {vitals.temperature || "--"} °C
                </span>
              </div>

              <div className="flex justify-between">
                <span className="text-slate-500">
                  Heart Rate
                </span>

                <span className="font-semibold text-slate-900">
                  {vitals.heartRate || "--"} bpm
                </span>
              </div>

              <div className="flex justify-between">
                <span className="text-slate-500">
                  SpO₂
                </span>

                <span className="font-semibold text-slate-900">
                  {vitals.oxygen || "--"} %
                </span>
              </div>
            </div>
          </div>

          {/* AI Assistance */}
          <div className="rounded-3xl border border-blue-100 bg-blue-50 p-6">
            <h3 className="font-bold text-blue-900">
              AI Assistance
            </h3>

            <p className="mt-3 text-sm leading-6 text-blue-900/80">
              The AI helps understand symptoms and communicate with the
              patient. It does not diagnose or recommend treatment.
            </p>
          </div>
        </aside>
      </main>

      {/* Bottom Navigation */}
      <div className="mx-auto flex max-w-6xl justify-between px-6 pb-10">
        <button
          onClick={() =>
            navigate("/vitals", {
              state: {
                patient,
                vitals,
              },
            })
          }
          className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 font-semibold text-slate-700 transition hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Vitals
        </button>

        <button
          onClick={handleContinue}
          className="flex items-center gap-2 rounded-xl bg-blue-600 px-6 py-3 font-semibold text-white transition hover:bg-blue-700"
        >
          Continue to Nurse Verification
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

export default SymptomChat;