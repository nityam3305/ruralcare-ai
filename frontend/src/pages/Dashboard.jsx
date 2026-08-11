import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import SearchBar from "../components/dashboard/SearchBar";
import ClinicStatus from "../components/dashboard/ClinicStatus";
import PriorityFilter from "../components/dashboard/PriorityFilter";
import StatsCard from "../components/dashboard/StatsCard";

import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ClipboardList,
  Clock3,
  Droplets,
  HeartPulse,
  LoaderCircle,
  LogOut,
  Plus,
  RefreshCw,
  ScrollText,
  Stethoscope,
  Thermometer,
  UserCog,
  Users,
} from "lucide-react";

import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { apiRequest } from "../services/apiClient";
import { canManageStaff, canViewAdminAuditLog, canViewCompletedAssessments, roleDisplayName, staffDisplayName } from "../services/accessPolicy.js";

const PRIORITY_ORDER = {
  Critical: 4,
  Urgent: 3,
  Moderate: 2,
  Low: 1,
};

const PRIORITY_STYLES = {
  Critical: {
    badge: "border-red-200 bg-red-50 text-red-700",
    dot: "bg-red-500",
    accent: "border-l-red-500",
  },

  Urgent: {
    badge:
      "border-orange-200 bg-orange-50 text-orange-700",
    dot: "bg-orange-500",
    accent: "border-l-orange-500",
  },

  Moderate: {
    badge:
      "border-yellow-200 bg-yellow-50 text-yellow-700",
    dot: "bg-yellow-500",
    accent: "border-l-yellow-500",
  },

  Low: {
    badge:
      "border-green-200 bg-green-50 text-green-700",
    dot: "bg-green-500",
    accent: "border-l-green-500",
  },
};

function formatVital(value, suffix) {
  if (
    value === undefined ||
    value === null ||
    value === ""
  ) {
    return "—";
  }

  return `${value}${suffix}`;
}

function formatWaitingTime(createdAt) {
  if (!createdAt) {
    return "Time unavailable";
  }

  const createdTime = new Date(createdAt).getTime();

  if (!Number.isFinite(createdTime)) {
    return "Time unavailable";
  }

  const differenceMinutes = Math.max(
    0,
    Math.floor((Date.now() - createdTime) / 60000)
  );

  if (differenceMinutes < 1) {
    return "Added just now";
  }

  if (differenceMinutes < 60) {
    return `Waiting ${differenceMinutes} min`;
  }

  const hours = Math.floor(differenceMinutes / 60);
  const remainingMinutes = differenceMinutes % 60;

  if (hours < 24) {
    return remainingMinutes > 0
      ? `Waiting ${hours}h ${remainingMinutes}m`
      : `Waiting ${hours}h`;
  }

  const days = Math.floor(hours / 24);

  return `Waiting ${days} day${days === 1 ? "" : "s"}`;
}

function formatAssessmentTime(createdAt) {
  if (!createdAt) {
    return "";
  }

  const date = new Date(createdAt);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function getPatientName(queueItem) {
  return (
    queueItem?.patient?.patientName ||
    queueItem?.patient?.name ||
    "Unknown Patient"
  );
}

function QueuePatientCard({
  patient,
  onReview,
}) {
  const priority = patient.priority || "Low";

  const styles =
    PRIORITY_STYLES[priority] ||
    PRIORITY_STYLES.Low;

  return (
    <article
      className={`rounded-2xl border border-l-4 border-slate-200 bg-white p-5 shadow-sm transition hover:border-blue-200 hover:shadow-md ${styles.accent}`}
    >
      <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <span
              className={`h-3 w-3 shrink-0 rounded-full ${styles.dot}`}
            />

            <h3 className="truncate text-lg font-bold text-slate-900">
              {getPatientName(patient)}
            </h3>

            <span
              className={`rounded-full border px-3 py-1 text-xs font-semibold ${styles.badge}`}
            >
              {priority}
            </span>

            <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-600">
              Queue #{patient.queuePosition ?? "—"}
            </span>
          </div>

          <p className="mt-2 text-sm text-slate-600">
            {patient.patient?.age ?? "Age unavailable"}{" "}
            years
            {patient.patient?.gender
              ? ` • ${patient.patient.gender}`
              : ""}
            {patient.patient?.language
              ? ` • ${patient.patient.language}`
              : ""}
          </p>

          <div className="mt-4 rounded-xl bg-slate-50 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Primary safety reason
            </p>

            <p className="mt-1 text-sm font-medium leading-6 text-slate-800">
              {patient.primaryReason ||
                patient.triageResult?.reasons?.[0] ||
                "Assessment requires healthcare worker review."}
            </p>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-500">
            <span className="flex items-center gap-2">
              <Clock3 className="h-4 w-4" />

              {formatWaitingTime(patient.createdAt)}
            </span>

            {formatAssessmentTime(patient.createdAt) && (
              <span>
                Assessed{" "}
                {formatAssessmentTime(patient.createdAt)}
              </span>
            )}

            <span className="flex items-center gap-2">
              <Stethoscope className="h-4 w-4" />

              {patient.status || "Awaiting Review"}
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-4 lg:items-end">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2">
            <div className="rounded-xl bg-red-50 px-3 py-2">
              <div className="flex items-center gap-2">
                <HeartPulse className="h-4 w-4 text-red-600" />

                <span className="text-xs text-slate-500">
                  HR
                </span>
              </div>

              <p className="mt-1 text-sm font-bold text-slate-900">
                {formatVital(
                  patient.vitals?.heartRate,
                  " bpm"
                )}
              </p>
            </div>

            <div className="rounded-xl bg-orange-50 px-3 py-2">
              <div className="flex items-center gap-2">
                <Thermometer className="h-4 w-4 text-orange-600" />

                <span className="text-xs text-slate-500">
                  Temp
                </span>
              </div>

              <p className="mt-1 text-sm font-bold text-slate-900">
                {formatVital(
                  patient.vitals?.temperature,
                  "°C"
                )}
              </p>
            </div>

            <div className="rounded-xl bg-cyan-50 px-3 py-2">
              <div className="flex items-center gap-2">
                <Droplets className="h-4 w-4 text-cyan-600" />

                <span className="text-xs text-slate-500">
                  SpO₂
                </span>
              </div>

              <p className="mt-1 text-sm font-bold text-slate-900">
                {formatVital(
                  patient.vitals?.oxygen,
                  "%"
                )}
              </p>
            </div>

            <div className="rounded-xl bg-violet-50 px-3 py-2">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-violet-600" />

                <span className="text-xs text-slate-500">
                  RR
                </span>
              </div>

              <p className="mt-1 text-sm font-bold text-slate-900">
                {formatVital(
                  patient.vitals?.respiratoryRate,
                  "/min"
                )}
              </p>
            </div>
          </div>

          {onReview && <button
            type="button"
            onClick={() => onReview(patient)}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 lg:w-auto"
          >
            Review Assessment

            <ArrowRight className="h-4 w-4" />
          </button>}
        </div>
      </div>
    </article>
  );
}

function Dashboard() {
  const navigate = useNavigate();

  const { user, logout } = useAuth();

  const [searchTerm, setSearchTerm] =
    useState("");

  const [
    selectedPriority,
    setSelectedPriority,
  ] = useState("All");

  const [queue, setQueue] = useState([]);

  const [statistics, setStatistics] =
    useState(null);

  const [loading, setLoading] =
    useState(true);

  const [refreshing, setRefreshing] =
    useState(false);

  const [error, setError] = useState("");

  const loadDashboardData = useCallback(
    async ({ background = false } = {}) => {
      if (background) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      setError("");

      try {
        const [
          queueResponse,
          statisticsResponse,
        ] = await Promise.all([
          apiRequest("/api/queue?limit=100"),

          apiRequest("/api/statistics"),
        ]);

        const queueData =
          await queueResponse.json();

        const statisticsData =
          await statisticsResponse.json();

        if (!queueResponse.ok) {
          throw new Error(
            queueData.error ||
              "Unable to load the patient queue."
          );
        }

        if (!statisticsResponse.ok) {
          throw new Error(
            statisticsData.error ||
              "Unable to load dashboard statistics."
          );
        }

        const today =
          new Date().toDateString();

        const todaysPatients = (
          Array.isArray(queueData.queue)
            ? queueData.queue
            : []
        ).filter((patient) => {
          if (!patient.createdAt) {
            return true;
          }

          const patientDate = new Date(
            patient.createdAt
          );

          if (
            Number.isNaN(
              patientDate.getTime()
            )
          ) {
            return true;
          }

          return (
            patientDate.toDateString() ===
            today
          );
        });

        setQueue(todaysPatients);

        const priorityCounts = {
          Critical: todaysPatients.filter(
            (patient) =>
              patient.priority ===
              "Critical"
          ).length,

          Urgent: todaysPatients.filter(
            (patient) =>
              patient.priority ===
              "Urgent"
          ).length,

          Moderate: todaysPatients.filter(
            (patient) =>
              patient.priority ===
              "Moderate"
          ).length,

          Low: todaysPatients.filter(
            (patient) =>
              patient.priority === "Low"
          ).length,
        };

        const successfulAiAssessments =
          todaysPatients.filter(
            (patient) =>
              patient.aiAvailable
          ).length;

        setStatistics({
          assessmentsToday:
            todaysPatients.length,

          totalAssessments:
            todaysPatients.length,

          prioritiesToday:
            priorityCounts,

          aiSuccessRate:
            todaysPatients.length > 0
              ? Math.round(
                  (successfulAiAssessments /
                    todaysPatients.length) *
                    100
                )
              : 0,

          backendStatistics:
            statisticsData.statistics ||
            null,
        });
      } catch (requestError) {
        console.error(
          "Dashboard request failed:",
          requestError
        );

        setError(
          requestError.message ||
            "The dashboard could not connect to the backend."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    []
  );

  useEffect(() => {
    // Initial loading is intentionally owned by this polling effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadDashboardData();

    const intervalId =
      window.setInterval(() => {
        loadDashboardData({
          background: true,
        });
      }, 30000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [loadDashboardData]);

  const filteredPatients =
    useMemo(() => {
      const normalizedSearch =
        searchTerm
          .trim()
          .toLowerCase();

      return [...queue]
        .filter((patient) => {
          const patientName =
            getPatientName(patient)
              .toLowerCase();

          const assessmentId = String(
            patient.assessmentId || ""
          ).toLowerCase();

          const matchesSearch =
            !normalizedSearch ||
            patientName.includes(
              normalizedSearch
            ) ||
            assessmentId.includes(
              normalizedSearch
            );

          const matchesPriority =
            selectedPriority === "All" ||
            patient.priority ===
              selectedPriority;

          return (
            matchesSearch &&
            matchesPriority
          );
        })
        .sort((first, second) => {
          const priorityDifference =
            (PRIORITY_ORDER[
              second.priority
            ] || 0) -
            (PRIORITY_ORDER[
              first.priority
            ] || 0);

          if (
            priorityDifference !== 0
          ) {
            return priorityDifference;
          }

          return (
            new Date(
              first.createdAt || 0
            ).getTime() -
            new Date(
              second.createdAt || 0
            ).getTime()
          );
        });
    }, [
      queue,
      searchTerm,
      selectedPriority,
    ]);

  const queueCounts = useMemo(
    () => ({
      Critical: queue.filter(
        (patient) =>
          patient.priority ===
          "Critical"
      ).length,

      Urgent: queue.filter(
        (patient) =>
          patient.priority ===
          "Urgent"
      ).length,

      Moderate: queue.filter(
        (patient) =>
          patient.priority ===
          "Moderate"
      ).length,

      Low: queue.filter(
        (patient) =>
          patient.priority === "Low"
      ).length,
    }),
    [queue]
  );

  const assessmentsToday =
    statistics?.assessmentsToday ??
    queue.length;

  const criticalToday =
    statistics?.prioritiesToday
      ?.Critical ??
    queueCounts.Critical;

  const aiAssessments = statistics
    ? Math.round(
        (statistics.assessmentsToday *
          statistics.aiSuccessRate) /
          100
      )
    : queue.filter(
        (patient) =>
          patient.aiAvailable
      ).length;

  const handleLogout = () => {
    logout();

    navigate("/login", {
      replace: true,
    });
  };

  async function handleReview(patient) {
    try {
      const response = await apiRequest(`/api/assessments/${encodeURIComponent(patient.assessmentId)}`);
      const data = await response.json();
      if (!response.ok || !data.assessment) throw new Error(data.error || "Assessment unavailable.");
      sessionStorage.setItem("currentAssessmentDraft", JSON.stringify(data.assessment));
      navigate(user?.role === "doctor" ? "/doctor-review" : "/triage-result", {
        state: { assessmentData: data.assessment, persistedAssessment: true },
      });
    } catch (reviewError) {
      setError(reviewError.message || "The assessment could not be opened.");
    }
  }

  const handleRefresh = () => {
    setRefreshing(true);

    window.setTimeout(() => {
      setRefreshing(false);
    }, 800);
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-6 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              Clinic Dashboard
            </h1>

            <p className="mt-1 text-sm text-slate-500">
              Live RuralCare AI
              clinical-priority queue
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5">
              <p className="text-sm font-semibold text-slate-900">
                {staffDisplayName(user)}
              </p>

              <p className="text-xs text-slate-500">
                {roleDisplayName(user?.role)}

                {user?.clinic
                  ? ` • ${user.clinic}`
                  : ""}
              </p>
            </div>

            {user?.role === "nurse" && <button
              type="button"
              onClick={() =>
                navigate("/assessment")
              }
              className="flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />

              New Assessment
            </button>}

            {canViewCompletedAssessments(user?.role) && <button
              type="button"
              onClick={() => navigate("/completed-assessments")}
              className="flex items-center justify-center gap-2 rounded-xl border border-blue-300 bg-blue-50 px-4 py-2.5 text-sm font-semibold text-blue-800 transition hover:bg-blue-100"
            >
              <ClipboardList className="h-4 w-4" />
              Completed Assessments
            </button>}
            <button type="button" onClick={() => navigate("/care-tasks")} className="flex items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800"><ClipboardList className="h-4 w-4" /> Care Tasks</button>

            {canManageStaff(user?.role) && <button
              type="button"
              onClick={() => navigate("/staff-management")}
              className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <UserCog className="h-4 w-4" /> Staff Management
            </button>}

            {canViewAdminAuditLog(user?.role) && <button
              type="button"
              onClick={() => navigate("/admin-audit")}
              className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <ScrollText className="h-4 w-4" /> Audit & Activity
            </button>}

            <button
              type="button"
              onClick={handleLogout}
              className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <LogOut className="h-4 w-4" />

              Logout
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-8">
        <div className="mb-8">
          <h2 className="text-2xl font-bold text-slate-900">
            Welcome back,{" "}
            {staffDisplayName(user)}
          </h2>

          <p className="mt-1 text-sm text-slate-500">
            Review live assessments
            sorted by deterministic
            clinical priority.
          </p>
          {user?.role === "hospital-admin" && (
            <p className="mt-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-medium text-blue-800">
              Read-only hospital administrator view. Clinical assessments and reviews remain restricted to nurses and doctors.
            </p>
          )}
        </div>

        <ClinicStatus />

        {error && (
          <div className="mb-6 flex flex-col gap-4 rounded-2xl border border-red-200 bg-red-50 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />

              <div>
                <h3 className="font-bold text-red-900">
                  Dashboard connection
                  problem
                </h3>

                <p className="mt-1 text-sm text-red-800">
                  {error}
                </p>

                <p className="mt-1 text-xs text-red-700">
                  Demo mode remains
                  available while the
                  backend is unavailable.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw
                className={`h-4 w-4 ${
                  refreshing
                    ? "animate-spin"
                    : ""
                }`}
              />

              Retry
            </button>
          </div>
        )}

        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
          <StatsCard
            title="Today's Assessments"
            value={assessmentsToday}
            subtitle={`${statistics?.totalAssessments ?? queue.length} saved today`}
            icon={Users}
            iconColor="text-blue-600"
            iconBg="bg-blue-100"
          />

          <StatsCard
            title="Critical Today"
            value={criticalToday}
            subtitle="Immediate review"
            icon={Activity}
            iconColor="text-red-600"
            iconBg="bg-red-100"
          />

          <StatsCard
            title="Waiting Queue"
            value={queue.length}
            subtitle={`${queueCounts.Urgent} urgent cases`}
            icon={ClipboardList}
            iconColor="text-amber-600"
            iconBg="bg-amber-100"
          />

          <StatsCard
            title="Validated AI Summaries"
            value={aiAssessments}
            subtitle={
              statistics
                ? `${statistics.aiSuccessRate}% available today`
                : "Documentation support"
            }
            icon={HeartPulse}
            iconColor="text-violet-600"
            iconBg="bg-violet-100"
          />
        </div>

        <section className="mt-8 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-6 flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div>
              <div className="flex items-center gap-3">
                <h2 className="text-2xl font-bold text-slate-900">
                  Live Priority Queue
                </h2>

                {refreshing && (
                  <LoaderCircle className="h-5 w-5 animate-spin text-blue-600" />
                )}
              </div>

              <p className="mt-1 text-sm text-slate-500">
                Critical patients appear
                first. AI does not
                influence queue order.
              </p>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <SearchBar
                value={searchTerm}
                onChange={setSearchTerm}
              />

              <button
                type="button"
                onClick={handleRefresh}
                disabled={refreshing}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-4 w-4 ${
                    refreshing
                      ? "animate-spin"
                      : ""
                  }`}
                />

                Refresh
              </button>

              <div className="rounded-xl bg-blue-50 px-4 py-3 text-center text-sm font-semibold text-blue-700">
                {filteredPatients.length}{" "}
                Patients
              </div>
            </div>
          </div>

          <PriorityFilter
            selected={selectedPriority}
            onSelect={
              setSelectedPriority
            }
          />

          <div className="mt-4 flex flex-wrap gap-2 text-xs font-semibold">
            <span className="rounded-full bg-red-50 px-3 py-1.5 text-red-700">
              Critical{" "}
              {queueCounts.Critical}
            </span>

            <span className="rounded-full bg-orange-50 px-3 py-1.5 text-orange-700">
              Urgent{" "}
              {queueCounts.Urgent}
            </span>

            <span className="rounded-full bg-yellow-50 px-3 py-1.5 text-yellow-700">
              Moderate{" "}
              {queueCounts.Moderate}
            </span>

            <span className="rounded-full bg-green-50 px-3 py-1.5 text-green-700">
              Low {queueCounts.Low}
            </span>
          </div>

          <div className="mt-6 space-y-4">
            {loading ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 py-16 text-center">
                <LoaderCircle className="mx-auto h-9 w-9 animate-spin text-blue-600" />

                <h3 className="mt-4 text-lg font-semibold text-slate-800">
                  Loading patient queue
                </h3>

                <p className="mt-1 text-sm text-slate-500">
                  Reading saved clinical
                  assessments.
                </p>
              </div>
            ) : filteredPatients.length >
              0 ? (
              filteredPatients.map(
                (patient) => (
                  <QueuePatientCard
                    key={
                      patient.assessmentId ||
                      patient.queuePosition
                    }
                    patient={patient}
                    onReview={user?.role === "hospital-admin" ? null : handleReview}
                  />
                )
              )
            ) : queue.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 py-14 text-center">
                <ClipboardList className="mx-auto h-10 w-10 text-slate-400" />

                <h3 className="mt-4 text-lg font-semibold text-slate-700">
                  No patients are waiting
                </h3>

                <p className="mt-2 text-sm text-slate-500">
                  Complete a new
                  assessment to add a
                  patient to the queue.
                </p>

                {user?.role === "nurse" && <button
                  type="button"
                  onClick={() =>
                    navigate(
                      "/assessment"
                    )
                  }
                  className="mt-5 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
                >
                  <Plus className="h-4 w-4" />

                  Start Assessment
                </button>}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 py-12 text-center">
                <h3 className="text-lg font-semibold text-slate-700">
                  No patients found
                </h3>

                <p className="mt-2 text-sm text-slate-500">
                  Change your search
                  term or priority
                  filter.
                </p>

                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm("");

                    setSelectedPriority(
                      "All"
                    );
                  }}
                  className="mt-4 text-sm font-semibold text-blue-600 hover:text-blue-700"
                >
                  Clear filters
                </button>
              </div>
            )}
          </div>
        </section>

        <section className="mt-6 rounded-3xl border border-blue-100 bg-blue-50 p-6">
          <div className="flex gap-4">
            <HeartPulse className="h-6 w-6 shrink-0 text-blue-600" />

            <div>
              <h3 className="font-bold text-blue-900">
                Explainable Clinical
                Support
              </h3>

              <p className="mt-2 text-sm leading-6 text-blue-900/80">
                Queue priority is
                determined only by the
                deterministic safety
                engine. Local AI assists
                with communication and
                documentation but cannot
                diagnose, prescribe, or
                change patient priority.
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

export default Dashboard;
