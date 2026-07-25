import { ArrowRight, HeartPulse, Languages, ShieldCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";

function Welcome() {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-600">
              <HeartPulse className="h-6 w-6 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">RuralCare AI</h1>
              <p className="text-xs text-slate-500">Rural Triage Assistant</p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-sm text-slate-600">
            <Languages className="h-4 w-4" />
            <span>Multilingual Support</span>
          </div>
        </div>
      </header>

      <main className="mx-auto flex min-h-[calc(100vh-73px)] max-w-7xl items-center px-6 py-16">
        <div className="grid w-full items-center gap-16 lg:grid-cols-2">
          <div>
            <div className="mb-6 inline-flex items-center gap-2 rounded-full bg-blue-50 px-4 py-2 text-sm font-medium text-blue-700">
              AI-Assisted Rural Healthcare
            </div>

            <h2 className="max-w-2xl text-4xl font-bold leading-tight tracking-tight text-slate-900 sm:text-5xl">
              Helping healthcare workers
              <span className="text-blue-600"> prioritize care faster.</span>
            </h2>

            <p className="mt-6 max-w-xl text-lg leading-8 text-slate-600">
              A multilingual triage assistant designed for rural clinics.
              Understand patient symptoms, organize vital information, and
              identify cases that may need urgent clinical attention.
            </p>

            <div className="mt-8 flex flex-col gap-4 sm:flex-row">
              <button
                onClick={() => navigate("/language")}
                className="flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-3.5 font-semibold text-white shadow-sm transition hover:bg-blue-700"
              >
                Start Assessment
                <ArrowRight className="h-5 w-5" />
              </button>

              <button
                onClick={() => navigate("/login")}
                className="rounded-xl border border-slate-300 bg-white px-6 py-3.5 font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                Healthcare Worker Login
              </button>
            </div>

            <p className="mt-5 text-sm text-slate-500">
              AI assists healthcare workers. Final clinical decisions remain
              with qualified healthcare professionals.
            </p>
          </div>

          <div className="relative">
            <div className="rounded-3xl border border-slate-200 bg-white p-8 shadow-xl shadow-slate-200/50">
              <div className="mb-8 flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-slate-500">
                    Today's Clinic Overview
                  </p>
                  <h3 className="mt-1 text-2xl font-bold text-slate-900">
                    Patient Prioritization
                  </h3>
                </div>

                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50">
                  <HeartPulse className="h-6 w-6 text-blue-600" />
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between rounded-xl border border-red-100 bg-red-50 p-4">
                  <div className="flex items-center gap-3">
                    <div className="h-3 w-3 rounded-full bg-red-500" />
                    <div>
                      <p className="font-semibold text-slate-900">Critical</p>
                      <p className="text-sm text-slate-500">
                        Immediate clinical evaluation
                      </p>
                    </div>
                  </div>
                  <span className="font-bold text-red-600">02</span>
                </div>

                <div className="flex items-center justify-between rounded-xl border border-orange-100 bg-orange-50 p-4">
                  <div className="flex items-center gap-3">
                    <div className="h-3 w-3 rounded-full bg-orange-500" />
                    <div>
                      <p className="font-semibold text-slate-900">Urgent</p>
                      <p className="text-sm text-slate-500">
                        Prioritize clinician assessment
                      </p>
                    </div>
                  </div>
                  <span className="font-bold text-orange-600">04</span>
                </div>

                <div className="flex items-center justify-between rounded-xl border border-yellow-100 bg-yellow-50 p-4">
                  <div className="flex items-center gap-3">
                    <div className="h-3 w-3 rounded-full bg-yellow-500" />
                    <div>
                      <p className="font-semibold text-slate-900">Moderate</p>
                      <p className="text-sm text-slate-500">
                        Assessment recommended
                      </p>
                    </div>
                  </div>
                  <span className="font-bold text-yellow-600">07</span>
                </div>

                <div className="flex items-center justify-between rounded-xl border border-green-100 bg-green-50 p-4">
                  <div className="flex items-center gap-3">
                    <div className="h-3 w-3 rounded-full bg-green-500" />
                    <div>
                      <p className="font-semibold text-slate-900">Low</p>
                      <p className="text-sm text-slate-500">
                        Routine clinical assessment
                      </p>
                    </div>
                  </div>
                  <span className="font-bold text-green-600">12</span>
                </div>
              </div>

              <div className="mt-6 flex gap-3 rounded-xl bg-slate-50 p-4">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />
                <p className="text-sm leading-6 text-slate-600">
                  The system provides triage support only. Healthcare workers
                  review patient information and make all final clinical
                  decisions.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

export default Welcome;