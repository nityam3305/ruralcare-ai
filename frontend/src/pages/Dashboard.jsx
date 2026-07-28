import { useState } from "react";
import SearchBar from "../components/dashboard/SearchBar";
import ClinicStatus from "../components/dashboard/ClinicStatus";
import PriorityFilter from "../components/dashboard/PriorityFilter";
import PatientCard from "../components/dashboard/PatientCard";
import StatsCard from "../components/dashboard/StatsCard";

import {
  Activity,
  ClipboardList,
  HeartPulse,
  LogOut,
  Plus,
  Users,
} from "lucide-react";

import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import mockPatients from "../data/mockPatients";

function Dashboard() {
  const navigate = useNavigate();

  const [searchTerm, setSearchTerm] = useState("");
  const [selectedPriority, setSelectedPriority] = useState("All");

  const { user, logout } = useAuth();

  const filteredPatients = mockPatients.filter((patient) => {
    const matchesSearch = patient.name
      .toLowerCase()
      .includes(searchTerm.toLowerCase());

    const matchesPriority =
      selectedPriority === "All" ||
      patient.priority === selectedPriority;

    return matchesSearch && matchesPriority;
  });
  const totalPatients = mockPatients.length;

const criticalPatients = mockPatients.filter(
  (patient) => patient.priority === "Critical"
).length;

const waitingPatients = mockPatients.filter(
  (patient) => patient.waitTime
).length;

const aiAssistedPatients = mockPatients.length;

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
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              Clinic Dashboard
            </h1>

            <p className="mt-1 text-sm text-slate-500">
              RuralCare AI triage queue for healthcare workers
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            {/* User */}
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
        {/* Welcome */}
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
  <StatsCard
    title="Today's Patients"
    value={totalPatients}
    subtitle="+3 from yesterday"
    icon={Users}
    iconColor="text-blue-600"
    iconBg="bg-blue-100"
  />

  <StatsCard
    title="Critical Cases"
    value={criticalPatients}
    subtitle="Immediate review"
    icon={Activity}
    iconColor="text-red-600"
    iconBg="bg-red-100"
  />

  <StatsCard
    title="Waiting Queue"
    value={waitingPatients}
    subtitle="Average wait: 18 min"
    icon={ClipboardList}
    iconColor="text-amber-600"
    iconBg="bg-amber-100"
  />

  <StatsCard
    title="AI Assessments"
    value={aiAssistedPatients}
    subtitle="Reviewed today"
    icon={HeartPulse}
    iconColor="text-violet-600"
    iconBg="bg-violet-100"
  />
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

          {/* Filters */}
          <PriorityFilter
            selected={selectedPriority}
            onSelect={setSelectedPriority}
          />

          
          {/* Patient List */}
<div className="mt-6 space-y-4">
  {filteredPatients.length > 0 ? (
    filteredPatients.map((patient) => (
      <PatientCard
        key={patient.id}
        patient={patient}
      />
    ))
  ) : (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 py-12 text-center">
      <h3 className="text-lg font-semibold text-slate-700">
        No patients found
      </h3>

      <p className="mt-2 text-sm text-slate-500">
        Try changing your search or priority filter.
      </p>
    </div>
  )}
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