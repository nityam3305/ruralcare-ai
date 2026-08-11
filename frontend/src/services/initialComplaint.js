import { apiRequest } from "./apiClient.js";

export function createInitialComplaintContext({ notes, language } = {}) {
  const originalText = typeof notes === "string" ? notes : "";
  if (!originalText.trim()) return null;
  return { source: "initial-complaint", originalText, translatedText: null, language: language || "English", findings: [], verified: false, extractionStatus: "pending" };
}

export async function extractInitialComplaint(context, { signal } = {}) {
  if (!context?.originalText?.trim()) return context;
  const response = await apiRequest("/api/conversation/initial-context", {
    method: "POST", headers: { "Content-Type": "application/json" }, signal,
    body: JSON.stringify({ originalText: context.originalText, language: context.language }),
  });
  const data = await response.json();
  if (!response.ok || !data?.context) throw new Error(data?.error || "Initial complaint extraction is unavailable.");
  return { ...context, ...data.context, originalText: context.originalText, findings: Array.isArray(data.context.findings) ? data.context.findings : [] };
}

export function confirmComplaintFinding(context, symptomId) {
  if (!context) return { context, symptom: null };
  let accepted = null;
  const findings = (context.findings || []).map((finding) => {
    if (finding.id !== symptomId || finding.reviewStatus === "confirmed") return finding;
    accepted = { ...finding, verified: true, displayStatus: "confirmed", source: "initial-complaint" };
    return { ...finding, reviewStatus: "confirmed" };
  });
  return { context: { ...context, findings }, symptom: accepted };
}

export function rejectComplaintFinding(context, symptomId) {
  if (!context) return context;
  return { ...context, findings: (context.findings || []).map((finding) => finding.id === symptomId ? { ...finding, reviewStatus: "rejected" } : finding) };
}

export function pendingComplaintFindings(context) {
  return (context?.findings || []).filter((finding) => !["confirmed", "rejected"].includes(finding.reviewStatus));
}
