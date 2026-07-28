import {
  ArrowRight,
  HeartPulse,
  Thermometer,
  Droplets,
  Activity,
  Clock3,
} from "lucide-react";

const priorityStyles = {
  Critical: "border-red-100 bg-red-50 text-red-700",
  Urgent: "border-orange-100 bg-orange-50 text-orange-700",
  Moderate: "border-yellow-100 bg-yellow-50 text-yellow-700",
  Low: "border-green-100 bg-green-50 text-green-700",
};

const dotStyles = {
  Critical: "bg-red-500",
  Urgent: "bg-orange-500",
  Moderate: "bg-yellow-500",
  Low: "bg-green-500",
};

function PatientCard({ patient }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 transition-all duration-300 hover:border-blue-200 hover:shadow-md">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        {/* Left Side */}
        <div className="flex items-start gap-4">
          <div
            className={`mt-2 h-3 w-3 shrink-0 rounded-full ${
              dotStyles[patient.priority]
            }`}
          />

          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="text-lg font-bold text-slate-900">
                {patient.name}
              </h3>

              <span
                className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                  priorityStyles[patient.priority]
                }`}
              >
                {patient.priority}
              </span>
            </div>

            <p className="mt-2 text-sm text-slate-600">
              Age <span className="font-medium">{patient.age}</span> •{" "}
              {patient.language}
            </p>

            <p className="mt-3 text-sm text-slate-700">
              <span className="font-semibold">Reason:</span>{" "}
              {patient.reason}
            </p>

            <div className="mt-4 flex items-center gap-2 text-sm text-slate-500">
              <Clock3 className="h-4 w-4" />
              Waiting {patient.waitTime}
            </div>
          </div>
        </div>

        {/* Right Side */}
        <div className="flex flex-col items-start gap-5 lg:items-end">
          {/* Vitals */}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-red-50 px-3 py-2">
              <div className="flex items-center gap-2">
                <HeartPulse className="h-4 w-4 text-red-600" />
                <span className="text-xs text-slate-500">HR</span>
              </div>

              <p className="mt-1 text-sm font-bold text-slate-900">
                {patient.heartRate}
              </p>
            </div>

            <div className="rounded-xl bg-blue-50 px-3 py-2">
              <div className="flex items-center gap-2">
                <Droplets className="h-4 w-4 text-blue-600" />
                <span className="text-xs text-slate-500">BP</span>
              </div>

              <p className="mt-1 text-sm font-bold text-slate-900">
                {patient.bloodPressure}
              </p>
            </div>

            <div className="rounded-xl bg-orange-50 px-3 py-2">
              <div className="flex items-center gap-2">
                <Thermometer className="h-4 w-4 text-orange-600" />
                <span className="text-xs text-slate-500">Temp</span>
              </div>

              <p className="mt-1 text-sm font-bold text-slate-900">
                {patient.temperature}
              </p>
            </div>

            <div className="rounded-xl bg-cyan-50 px-3 py-2">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-cyan-600" />
                <span className="text-xs text-slate-500">SpO₂</span>
              </div>

              <p className="mt-1 text-sm font-bold text-slate-900">
                {patient.oxygen}
              </p>
            </div>
          </div>

          {/* Button */}
          <button
            onClick={() => console.log("Review patient:", patient)}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
          >
            Review
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

export default PatientCard;