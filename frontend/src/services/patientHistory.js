import { apiRequest } from "./apiClient.js";
import { fetchCompletedAssessmentDetail } from "./completedAssessments.js";

export function patientLookupPath({ query = "", limit = 10 } = {}) {
  const cleanQuery = String(query || "").trim().slice(0, 100);
  const boundedLimit = Math.min(20, Math.max(1, Math.floor(Number(limit) || 10)));
  const params = new URLSearchParams({ query: cleanQuery, limit: String(boundedLimit) });
  return `/api/patients/lookup?${params}`;
}

export async function lookupReturningPatients(options) {
  const response = await apiRequest(patientLookupPath(options));
  const data = await response.json();
  if (!response.ok) throw new Error(data?.error || "Unable to search patient history.");
  return Array.isArray(data.patients) ? data.patients : [];
}

export function mergeSelectedPatient(form, patient, dirtyFields = []) {
  const next = { ...form };
  const protectedFields = new Set(dirtyFields);
  for (const field of ["patientName", "age", "gender", "language", "phone"]) {
    if (!protectedFields.has(field) && patient?.[field] !== null && patient?.[field] !== undefined) {
      next[field] = patient[field];
    }
  }
  return { ...next, patientId: patient?.patientId || "" };
}

export { fetchCompletedAssessmentDetail };
