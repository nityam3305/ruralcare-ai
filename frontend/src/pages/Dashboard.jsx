import { useState } from "react";
import SearchBar from "../components/dashboard/SearchBar";
import ClinicStatus from "../components/dashboard/ClinicStatus";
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
import { useAuth } from "../context/AuthContext";
import mockPatients from "../data/mockPatients";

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

function Dashboard() {
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState("");

  const { user, logout } = useAuth();
  const filteredPatients = mockPatients.filter((patient) =>
  patient.name.toLowerCase().includes(searchTerm.toLowerCase())
);

  const handleLogout = () => {
    logout();

    navigate("/login", {
      replace: true,
    });
  };

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Header */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-6 py-4 lg:flex-row lg:items-center lg:justify-between">
          {/* Dashboard Title */}
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              Clinic Dashboard
            </h1>

            <p className="mt-1 text-sm text-slate-500">
              RuralCare AI triage queue for healthcare workers
            </p>
          </div>

          {/* User + Actions */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            {/* Logged-in User */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5">
              <p className="text-sm font-semibold text-slate-900">
                {user?.name || "Healthcare Worker"}
              </p>

              <p className="text-xs text-slate-500">
                {user?.role || "Healthcare Worker"}
                {user?.clinic ? ` • ${user.clinic}` : ""}
              </p>
            </div>

            {/* New Assessment */}
            <button
              onClick={() => navigate("/assessment")}
              className="flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              New Assessment
            </button>

            {/* Logout */}
            <button
              onClick={handleLogout}
              className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <LogOut className="h-4 w-4" />
              Logout
            </button>
          </div>
        </div>
      </header>

      {/* Main */}
      <main className="mx-auto max-w-7xl px-6 py-8">
        {/* Welcome Message */}
        <div className="mb-8">
          <h2 className="text-2xl font-bold text-slate-900">
            Welcome back, {user?.name || "Healthcare Worker"}
          </h2>

          <p className="mt-1 text-sm text-slate-500">
            Review today's patient queue and prioritize clinical assessments.
          </p>
        </div>
        <ClinicStatus />
      

        {/* Stats */}
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
          {/* Total Patients */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-slate-500">
                Total Patients
              </p>

              <Users className="h-5 w-5 text-slate-400" />
            </div>

            <h2 className="mt-4 text-3xl font-bold text-slate-900">
              24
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
              2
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
              14
            </h2>

            <p className="mt-2 text-sm text-slate-500">
              Pending assessment
            </p>
          </div>

          {/* AI Assisted */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-slate-500">
                AI Assisted
              </p>

              <HeartPulse className="h-5 w-5 text-blue-600" />
            </div>

            <h2 className="mt-4 text-3xl font-bold text-slate-900">
              18
            </h2>

            <p className="mt-2 text-sm text-slate-500">
              Reviewed this shift
            </p>
          </div>
        </div>

        {/* Priority Queue */}
        <div className="mt-8 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-2xl font-bold text-slate-900">
                Priority Queue
              </h2>

              <p className="mt-1 text-sm text-slate-500">
                Patients are sorted by urgency for healthcare worker review
              </p>
            </div>

            <div className="flex items-center gap-4">
  <SearchBar
    value={searchTerm}
    onChange={setSearchTerm}
  />

  <div className="rounded-xl bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700">
    {filteredPatients.length} Patients
  </div>
</div>
</div>
          {/* Patient List */}
          <div className="space-y-4">
            {filteredPatients.map((patient) => (
              <div
                key={patient.id}
                className="flex flex-col gap-4 rounded-2xl border border-slate-200 p-5 lg:flex-row lg:items-center lg:justify-between"
              >
                {/* Patient Information */}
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
                      Age {patient.age} • {patient.language} •{" "}
                      {patient.reason}
                    </p>

                    <p className="mt-2 text-xs text-slate-500">
                      Estimated wait: {patient.waitTime}
                    </p>
                  </div>
                </div>

                {/* Review Button */}
                <button
                  onClick={() => {
                    // Placeholder for future patient review page
                    console.log("Review patient:", patient);
                  }}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
                >
                  Review
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* AI Safety Notice */}
        <div className="mt-6 rounded-3xl border border-blue-100 bg-blue-50 p-6">
          <div className="flex gap-4">
            <HeartPulse className="h-6 w-6 shrink-0 text-blue-600" />

            <div>
              <h3 className="font-bold text-blue-900">
                AI-Assisted Clinical Support
              </h3>

              <p className="mt-2 text-sm leading-6 text-blue-900/80">
                RuralCare AI helps healthcare workers organize patient
                information and prioritize cases. AI-generated insights are
                intended to support clinical workflows and do not replace
                professional medical judgment.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

export default Dashboard;