import { apiRequest } from "./apiClient.js";

export function completedHistoryPath({ limit = 100, search = "" } = {}) {
  const boundedLimit = Math.min(500, Math.max(1, Math.floor(Number(limit) || 100)));
  const params = new URLSearchParams({ limit: String(boundedLimit) });
  const cleanSearch = String(search || "").trim().slice(0, 100);
  if (cleanSearch) params.set("search", cleanSearch);
  return `/api/completed-assessments?${params}`;
}

async function readResponse(response, fallback) {
  const data = await response.json();
  if (!response.ok) throw new Error(data?.error || fallback);
  return data;
}

export async function fetchCompletedAssessments(options) {
  const data = await readResponse(
    await apiRequest(completedHistoryPath(options)),
    "Unable to load completed assessments."
  );
  return Array.isArray(data.assessments) ? data.assessments : [];
}

export async function fetchCompletedAssessmentDetail(assessmentId) {
  const cleanId = String(assessmentId || "").trim();
  if (!cleanId) throw new Error("Assessment ID is required.");
  const data = await readResponse(
    await apiRequest(`/api/assessments/${encodeURIComponent(cleanId)}`),
    "Unable to load assessment details."
  );
  return data.assessment;
}

export function isCompletedRecord(record) {
  return record?.workflowStatus === "completed" || record?.doctorReview?.reviewStatus === "completed";
}
