import { ArrowRight } from "lucide-react";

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
    <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 p-5 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex items-start gap-4">
        <div
          className={`mt-1 h-3 w-3 shrink-0 rounded-full ${
            dotStyles[patient.priority]
          }`}
        />

        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-lg font-semibold text-slate-900">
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

          <p className="mt-1 text-sm text-slate-600">
            Age {patient.age} • {patient.language} • {patient.reason}
          </p>

          <p className="mt-2 text-xs text-slate-500">
            Estimated wait: {patient.waitTime}
          </p>
        </div>
      </div>

      <button
        onClick={() => console.log("Review patient:", patient)}
        className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
      >
        Review
        <ArrowRight className="h-4 w-4" />
      </button>
    </div>
  );
}

export default PatientCard;