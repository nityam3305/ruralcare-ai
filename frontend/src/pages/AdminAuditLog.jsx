import { useEffect, useState } from "react";
import { ArrowLeft, ChevronDown, ChevronUp, ScrollText, Search } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { safeUxError } from "../services/uxMessages.js";
import { fetchAdminAuditLog } from "../services/adminAuditLog.js";

const EVENT_LABELS = {
  assessment_started: "Assessment Recorded", assessment_completed: "Assessment Completed",
  doctor_review_submitted: "Doctor Review Submitted", clinical_reasoning_completed: "Clinical Reasoning Completed",
  clinical_reasoning_fallback: "Clinical Reasoning Fallback", staff_created: "Staff Created",
  staff_activated: "Staff Activated", staff_deactivated: "Staff Deactivated",
  hospital_profile_updated: "Hospital Profile Updated", administrative_activity: "Administrative Activity",
};

export default function AdminAuditLog() {
  const navigate = useNavigate();
  const [filters, setFilters] = useState({ search: "", eventType: "", actor: "", limit: 50, offset: 0 });
  const [result, setResult] = useState({ events: [], pagination: {} });
  const [status, setStatus] = useState({ loading: true, error: "" });
  const [expanded, setExpanded] = useState("");

  async function load(nextFilters) {
    setStatus({ loading: true, error: "" });
    try { setResult(await fetchAdminAuditLog(nextFilters)); setStatus({ loading: false, error: "" }); }
    catch { setStatus({ loading: false, error: safeUxError("activity") }); }
  }

  useEffect(() => {
    let active = true;
    fetchAdminAuditLog({ search: "", eventType: "", actor: "", limit: 50, offset: 0 })
      .then((data) => { if (active) { setResult(data); setStatus({ loading: false, error: "" }); } })
      .catch(() => { if (active) setStatus({ loading: false, error: safeUxError("activity") }); });
    return () => { active = false; };
  }, []);

  function submit(event) {
    event.preventDefault();
    const next = { ...filters, offset: 0 };
    setFilters(next);
    load(next);
  }

  function move(offset) {
    const next = { ...filters, offset };
    setFilters(next);
    load(next);
  }

  return <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6">
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div><h1 className="flex items-center gap-2 text-3xl font-bold text-slate-900"><ScrollText className="h-7 w-7" /> Audit & Activity</h1><p className="text-slate-600">Read-only activity for your authenticated hospital.</p></div>
        <button type="button" onClick={() => navigate("/dashboard")} className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 font-semibold"><ArrowLeft className="h-4 w-4" /> Dashboard</button>
      </header>
      <form onSubmit={submit} className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-4">
        <div className="relative sm:col-span-2"><Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" /><input value={filters.search} onChange={(event) => setFilters((p) => ({ ...p, search: event.target.value }))} placeholder="Search event, assessment, patient or staff" className="w-full rounded-xl border border-slate-300 py-2.5 pl-10 pr-3" /></div>
        <select value={filters.eventType} onChange={(event) => setFilters((p) => ({ ...p, eventType: event.target.value }))} className="rounded-xl border border-slate-300 bg-white px-3 py-2.5"><option value="">All event types</option>{Object.entries(EVENT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
        <button className="rounded-xl bg-blue-600 px-4 py-2.5 font-semibold text-white">Apply Filters</button>
      </form>
      {status.error && <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-800">{status.error}</p>}
      <section className="space-y-3">
        {status.loading ? <p className="rounded-xl bg-white p-5 text-slate-500">Loading hospital activity...</p> : result.events.length === 0 ? <p className="rounded-xl bg-white p-5 text-slate-500">No matching activity records.</p> : result.events.map((event) => {
          const isExpanded = expanded === event.id;
          return <article key={event.id} className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div><p className="font-bold text-slate-900">{EVENT_LABELS[event.eventType] || event.eventType}</p><p className="mt-1 text-sm text-slate-600">{event.summary}</p><p className="mt-2 text-xs text-slate-500">Actor: {event.actor?.displayName || event.actor?.userId || "System"}{event.actor?.role ? ` · ${event.actor.role}` : ""}</p><p className="text-xs text-slate-500">Context: {event.assessmentId || event.subjectId || "Hospital activity"}</p></div>
              <div className="text-left sm:text-right"><time className="text-xs text-slate-500">{new Date(event.timestamp).toLocaleString()}</time>{Object.keys(event.metadata || {}).length > 0 && <button type="button" onClick={() => setExpanded(isExpanded ? "" : event.id)} className="mt-2 flex items-center gap-1 text-sm font-semibold text-blue-700 sm:ml-auto">Details {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}</button>}</div>
            </div>
            {isExpanded && <dl className="mt-3 grid gap-2 rounded-xl bg-slate-50 p-3 text-sm sm:grid-cols-2">{Object.entries(event.metadata).map(([key, value]) => <div key={key}><dt className="font-semibold text-slate-700">{key}</dt><dd className="text-slate-600">{value === null ? "Not recorded" : String(value)}</dd></div>)}</dl>}
          </article>;
        })}
      </section>
      <div className="flex items-center justify-between gap-3"><button type="button" disabled={!result.pagination.offset} onClick={() => move(Math.max(0, (result.pagination.offset || 0) - (result.pagination.limit || 50)))} className="rounded-xl border border-slate-300 bg-white px-4 py-2 font-semibold disabled:opacity-50">Previous</button><span className="text-sm text-slate-500">{result.pagination.total || 0} events</span><button type="button" disabled={!result.pagination.hasMore} onClick={() => move(result.pagination.nextOffset)} className="rounded-xl border border-slate-300 bg-white px-4 py-2 font-semibold disabled:opacity-50">Next</button></div>
    </div>
  </main>;
}
