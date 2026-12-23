import { useEffect, useState } from "react";
import { ArrowLeft, CheckCircle2, ClipboardCheck, LoaderCircle, Search, ShieldCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { fetchCompletedAssessmentDetail, fetchCompletedAssessments } from "../services/completedAssessments.js";
import { formatClinicalFieldName, formatClinicalTimestamp, formatClinicalValue, safeUxError } from "../services/uxMessages.js";

function value(value, fallback = "Not recorded") {
  return value === undefined || value === null || value === "" ? fallback : String(value);
}

function EvidenceList({ symptom }) {
  const history = Array.isArray(symptom.assertionHistory) ? symptom.assertionHistory : [];
  const evidence = symptom.evidence ? [symptom.evidence] : [];
  const items = history.length ? history : evidence;
  if (!items.length) return <p className="mt-2 text-xs text-slate-500">No structured evidence was stored.</p>;
  return <ul className="mt-2 space-y-1 text-xs text-slate-600">{items.map((item, index) => (
    <li key={item.assertionId || index}>{value(item.originalText || item.evidenceText || item.text)} · {value(item.source, "unknown source")}</li>
  ))}</ul>;
}

export default function CompletedAssessments() {
  const navigate = useNavigate();
  const [assessments, setAssessments] = useState([]);
  const [selected, setSelected] = useState(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState("");

  async function loadHistory(term = "") {
    setLoading(true); setError("");
    try { setAssessments(await fetchCompletedAssessments({ limit: 100, search: term })); }
    catch { setError(safeUxError("history")); }
    finally { setLoading(false); }
  }

  useEffect(() => {
    // Initial history loading is owned by this mount effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadHistory();
  }, []);

  async function openAssessment(assessmentId) {
    setDetailLoading(true); setError("");
    try { setSelected(await fetchCompletedAssessmentDetail(assessmentId)); }
    catch { setError(safeUxError("assessment")); }
    finally { setDetailLoading(false); }
  }

  const review = selected?.doctorReview || {};
  const rules = Array.isArray(selected?.triageResult?.triggeredRules) ? selected.triageResult.triggeredRules : [];
  const symptoms = Array.isArray(selected?.symptoms) ? selected.symptoms : [];
  const conversation = Array.isArray(selected?.conversation) ? selected.conversation : [];
  const unmapped = Array.isArray(selected?.unmappedFindings) ? selected.unmappedFindings : [];

  return <main className="min-h-screen bg-slate-50 px-4 py-6 sm:px-6">
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <button type="button" onClick={() => navigate("/dashboard")} className="inline-flex items-center gap-2 text-sm font-semibold text-blue-700"><ArrowLeft className="h-4 w-4" /> Dashboard</button>
        <div className="mt-4 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div><h1 className="text-2xl font-bold text-slate-900">Completed Assessments</h1><p className="mt-1 text-sm text-slate-600">Read-only doctor-reviewed history for your hospital.</p></div>
          <form onSubmit={(event) => { event.preventDefault(); loadHistory(search); }} className="flex gap-2">
            <input value={search} onChange={(event) => setSearch(event.target.value)} maxLength={100} placeholder="Patient or assessment ID" className="min-w-0 rounded-xl border border-slate-300 px-4 py-2.5" />
            <button className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 font-semibold text-white"><Search className="h-4 w-4" /> Search</button>
          </form>
        </div>
      </header>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-800">{error}</div>}
      <div className="grid gap-6 lg:grid-cols-[0.85fr_1.15fr]">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-bold text-slate-900">Completed history</h2>
          {loading ? <LoaderCircle className="mx-auto mt-10 h-8 w-8 animate-spin text-blue-600" /> : assessments.length ? <div className="mt-4 space-y-3">{assessments.map((assessment) => (
            <button key={assessment.assessmentId} type="button" onClick={() => openAssessment(assessment.assessmentId)} className="w-full rounded-xl border border-slate-200 p-4 text-left hover:border-blue-300 hover:bg-blue-50">
              <div className="flex justify-between gap-3"><strong>{assessment.patient?.patientName || "Unknown Patient"}</strong><span className="text-sm font-bold text-slate-700">{assessment.finalPriority || "—"}</span></div>
              <p className="mt-1 text-xs text-slate-500">{assessment.assessmentId}</p>
              <p className="mt-2 text-sm text-slate-700">Disposition: {value(assessment.disposition)}</p>
              <p className="mt-1 text-xs text-slate-500">Completed: {formatClinicalTimestamp(assessment.completedAt)}</p>
            </button>
          ))}</div> : <p className="mt-8 text-center text-sm text-slate-500">No completed assessments found.</p>}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          {detailLoading ? <LoaderCircle className="mx-auto mt-10 h-8 w-8 animate-spin text-blue-600" /> : !selected ? <p className="py-16 text-center text-slate-500">Select a completed assessment to view its stored details.</p> : <div className="space-y-6">
            <div><div className="flex items-center gap-2 text-emerald-700"><CheckCircle2 className="h-5 w-5" /><span className="font-bold">Completed · Read only</span></div><h2 className="mt-2 text-xl font-bold">{value(selected.patient?.patientName)}</h2><p className="text-sm text-slate-500">Assessment {selected.assessmentId}</p><p className="mt-2 text-sm">Created: {formatClinicalTimestamp(selected.createdAt)} · Completed: {formatClinicalTimestamp(selected.completedAt || review.reviewedAt)}</p></div>
            <div className="grid gap-3 sm:grid-cols-2"><div className="rounded-xl bg-slate-50 p-4"><b>Original priority</b><p>{value(selected.triageResult?.priority)}</p></div><div className="rounded-xl bg-slate-50 p-4"><b>Final priority</b><p>{value(selected.finalClinicalPriority || review.finalPriority)}</p></div></div>
            <div><h3 className="flex items-center gap-2 font-bold"><ShieldCheck className="h-5 w-5" /> Triggered rules</h3><ul className="mt-2 space-y-2">{rules.length ? rules.map((rule, index) => <li key={rule.id || index} className="rounded-lg bg-slate-50 p-3 text-sm"><b>{value(rule.id)}</b> — {value(rule.reason)} {rule.observedValue !== undefined && `(observed ${rule.observedValue}${rule.unit || ""}, ${rule.operator} ${rule.threshold}${rule.unit || ""})`}</li>) : <li className="text-sm text-slate-500">No triggered rules.</li>}</ul></div>
            {selected.emergencyHandoff && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-950"><h3 className="font-bold">Emergency handoff · Read only</h3><p className="mt-2"><b>Status:</b> {value(selected.emergencyHandoff.status)}</p><p><b>Triggered:</b> {value(selected.emergencyHandoff.triggeredAt)}</p><p><b>Initiated:</b> {value(selected.emergencyHandoff.initiatedAt)}</p><p><b>Destination:</b> {value(selected.emergencyHandoff.destinationType)}</p><p><b>Reason codes:</b> {Array.isArray(selected.emergencyHandoff.reasonCodes) && selected.emergencyHandoff.reasonCodes.length ? selected.emergencyHandoff.reasonCodes.join(", ") : "Not recorded"}</p>{selected.emergencyHandoff.notes && <p><b>Factual note:</b> {selected.emergencyHandoff.notes}</p>}</div>}
            <div><h3 className="font-bold">Patient snapshot</h3><p className="mt-2 text-sm">Age: {value(selected.patient?.age)} · Gender: {value(selected.patient?.gender)} · Language: {value(selected.patient?.language)}</p></div>
            <div><h3 className="font-bold">Vitals</h3><div className="mt-2 grid gap-2 sm:grid-cols-3">{Object.entries(selected.vitals || {}).map(([key, item]) => <div key={key} className="rounded-lg bg-slate-50 p-3 text-sm"><b>{formatClinicalFieldName(key)}</b><p>{formatClinicalValue(key, item)}</p></div>)}</div></div>
            <div><h3 className="font-bold">Symptoms and evidence</h3><div className="mt-2 space-y-2">{symptoms.length ? symptoms.map((symptom, index) => <article key={symptom.id || index} className="rounded-lg border border-slate-200 p-3 text-sm"><b>{value(symptom.name || symptom.id)}</b><p>Status: {symptom.present === false ? "Denied" : "Present"} · Duration: {value(symptom.duration)} · Severity: {value(symptom.severity)}</p>{Object.keys(symptom.attributes || {}).length > 0 && <p>Clinical details: {formatClinicalValue("attributes", symptom.attributes)}</p>}<EvidenceList symptom={symptom} /></article>) : <p className="text-sm text-slate-500">No symptoms recorded.</p>}</div></div>
            <div><h3 className="font-bold">Conversation</h3><div className="mt-2 space-y-2">{conversation.length ? conversation.map((message, index) => <div key={message.id || index} className="rounded-lg bg-slate-50 p-3 text-sm"><b>{message.role === "assistant" ? "Clinical Assistant" : message.role === "patient" ? "Patient" : "Clinical note"}</b><p>{value(message.originalText || message.content || message.message)}</p></div>) : <p className="text-sm text-slate-500">No conversation stored.</p>}</div></div>
            <div><h3 className="font-bold">Unmapped nurse-review findings</h3><ul className="mt-2 space-y-1 text-sm">{unmapped.length ? unmapped.map((finding, index) => <li key={index}>{value(finding.originalText || finding.findingText || finding.text)}</li>) : <li className="text-slate-500">None recorded.</li>}</ul></div>
            <div className="rounded-xl border border-blue-200 bg-blue-50 p-4"><h3 className="flex items-center gap-2 font-bold text-blue-950"><ClipboardCheck className="h-5 w-5" /> Doctor review</h3><div className="mt-3 grid gap-2 text-sm sm:grid-cols-2"><p><b>Doctor:</b> {value(review.doctorName)}</p><p><b>Reviewed:</b> {value(review.reviewedAt)}</p><p><b>Decision:</b> {value(review.priorityDecision)}</p><p><b>Disposition:</b> {value(review.disposition)}</p></div><p className="mt-3 text-sm"><b>Diagnosis:</b> {value(review.diagnosis)}</p><p className="mt-2 text-sm"><b>Treatment plan:</b> {value(review.treatmentPlan)}</p><p className="mt-2 text-sm"><b>Doctor notes:</b> {value(review.doctorNotes || review.notes)}</p>{review.overrideReason && <p className="mt-2 text-sm"><b>Override reason:</b> {review.overrideReason}</p>}</div>
          </div>}
        </section>
      </div>
    </div>
  </main>;
}
