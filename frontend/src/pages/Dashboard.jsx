import {
  Activity,
  ArrowRight,
  ClipboardList,
  HeartPulse,
  LogOut,
  Plus,
  Users,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import mockPatients from "../data/mockPatients";
import { useAuth } from "../context/AuthContext";

const priorityStyles = {
  Critical:
    "border-red-100 bg-red-50 text-red-700",

  Urgent:
    "border-orange-100 bg-orange-50 text-orange-700",

  Moderate:
    "border-yellow-100 bg-yellow-50 text-yellow-700",

  Low:
    "border-green-100 bg-green-50 text-green-700",
};

const dotStyles = {
  Critical: "bg-red-500",
  Urgent: "bg-orange-500",
  Moderate: "bg-yellow-500",
  Low: "bg-green-500",
};

function Dashboard() {
  const navigate = useNavigate();

  const {
    user,
    logout,
  } = useAuth();

  const totalPatients = mockPatients.length;

  const criticalPatients = mockPatients.filter(
    (patient) => patient.priority === "Critical"
  ).length;

  const waitingPatients = mockPatients.filter(
    (patient) =>
      patient.status === "Waiting" ||
      patient.status === "Pending"
  ).length;

  const aiAssistedPatients = mockPatients.filter(
    (patient) => patient.aiAssisted
  ).length;

  const handleLogout = () => {
    logout();

    navigate("/login", {
      replace: true,
    });
  };

  const handleReview = (patient) => {
    // For now, start a new assessment with
    // the selected mock patient.
    navigate("/assessment", {
      state: {
        patient: {
          patientName: patient.name,
          age: patient.age,
          language: patient.language,
          notes: patient.reason,
        },
      },
    });
  };

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Header */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-6 px-6 py-4">
          {/* Brand */}
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              Clinic Dashboard
            </h1>

            <p className="mt-1 text-sm text-slate-500">
              RuralCare AI triage queue for healthcare workers
            </p>
          </div>

          {/* User Actions */}
          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-semibold text-slate-900">
                {user?.name || "Healthcare Worker"}
              </p>

              <p className="text-xs text-slate-500">
                {user?.role || "Healthcare Worker"}
              </p>
            </div>

            <button
              onClick={handleLogout}
              className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">
                Logout
              </span>
            </button>

            <button
              onClick={() => navigate("/assessment")}
              className="flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              New Assessment
            </button>
          </div>
        </div>
      </header>

      {/* Main */}
      <main className="mx-auto max-w-7xl px-6 py-8">
        {/* Welcome */}
        <div className="mb-8">
          <h2 className="text-2xl font-bold text-slate-900">
            Welcome back, {user?.name || "Healthcare Worker"}
          </h2>

          <p className="mt-1 text-sm text-slate-500">
            Review the current patient queue and prioritize
            clinical assessments.
          </p>
        </div>

        {/* Stats */}
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
          {/* Total */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-slate-500">
                Total Patients
              </p>

              <Users className="h-5 w-5 text-slate-400" />
            </div>

            <h2 className="mt-4 text-3xl font-bold text-slate-900">
              {totalPatients}
            </h2>

            <p className="mt-2 text-sm text-slate-500">
              Today's clinic queue
            </p>
          </div>

          {/* Critical */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-slate-500">
                Critical
              </p>

              <Activity className="h-5 w-5 text-red-500" />
            </div>

            <h2 className="mt-4 text-3xl font-bold text-slate-900">
              {criticalPatients}
            </h2>

            <p className="mt-2 text-sm text-slate-500">
              Needs immediate review
            </p>
          </div>

          {/* Waiting */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-slate-500">
                Waiting
              </p>

              <ClipboardList className="h-5 w-5 text-slate-400" />
            </div>

            <h2 className="mt-4 text-3xl font-bold text-slate-900">
              {waitingPatients}
            </h2>

            <p className="mt-2 text-sm text-slate-500">
              Pending assessment
            </p>
          </div>

          {/* AI */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-slate-500">
                AI Assisted
              </p>

              <HeartPulse className="h-5 w-5 text-blue-600" />
            </div>

            <h2 className="mt-4 text-3xl font-bold text-slate-900">
              {aiAssistedPatients}
            </h2>

            <p className="mt-2 text-sm text-slate-500">
              Reviewed this shift
            </p>
          </div>
        </div>

        {/* Priority Queue */}
        <div className="mt-8 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-2xl font-bold text-slate-900">
                Priority Queue
              </h2>

              <p className="mt-1 text-sm text-slate-500">
                Patients are sorted by urgency for healthcare
                worker review
              </p>
            </div>

            <div className="rounded-xl bg-slate-50 px-4 py-2 text-sm font-medium text-slate-600">
              {totalPatients} patients
            </div>
          </div>

          {/* Patient List */}
          <div className="space-y-4">
            {mockPatients.length > 0 ? (
              mockPatients.map((patient) => (
                <div
                  key={patient.id}
                  className="flex flex-col gap-4 rounded-2xl border border-slate-200 p-5 transition hover:border-blue-200 hover:shadow-sm lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="flex items-start gap-4">
                    {/* Priority Dot */}
                    <div
                      className={`mt-1 h-3 w-3 shrink-0 rounded-full ${
                        dotStyles[patient.priority] ||
                        "bg-slate-400"
                      }`}
                    />

                    <div>
                      {/* Name + Priority */}
                      <div className="flex flex-wrap items-center gap-3">
                        <h3 className="text-lg font-semibold text-slate-900">
                          {patient.name}
                        </h3>

                        <span
                          className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                            priorityStyles[
                              patient.priority
                            ] ||
                            "border-slate-200 bg-slate-50 text-slate-600"
                          }`}
                        >
                          {patient.priority}
                        </span>
                      </div>

                      {/* Details */}
                      <p className="mt-1 text-sm text-slate-600">
                        Age {patient.age} •{" "}
                        {patient.language} •{" "}
                        {patient.reason}
                      </p>

                      {/* Wait */}
                      <p className="mt-2 text-xs text-slate-500">
                        Estimated wait:{" "}
                        {patient.waitTime || "Not available"}
                      </p>
                    </div>
                  </div>

                  {/* Review */}
                  <button
                    onClick={() =>
                      handleReview(patient)
                    }
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
                  >
                    Review
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              ))
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-300 p-10 text-center">
                <p className="font-semibold text-slate-700">
                  No patients in the queue
                </p>

                <p className="mt-1 text-sm text-slate-500">
                  Start a new assessment to add a patient.
                </p>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

export default Dashboard;