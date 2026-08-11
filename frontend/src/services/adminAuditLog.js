import { apiRequest } from "./apiClient.js";

export function auditLogPath(filters = {}) {
  const params = new URLSearchParams();
  const limit = Math.min(200, Math.max(1, Math.floor(Number(filters.limit) || 50)));
  const offset = Math.min(100000, Math.max(0, Math.floor(Number(filters.offset) || 0)));
  params.set("limit", String(limit));
  params.set("offset", String(offset));
  for (const field of ["eventType", "actor", "assessmentId", "patientId", "search", "from", "to"]) {
    const value = String(filters[field] || "").trim().slice(0, 128);
    if (value) params.set(field, value);
  }
  return `/api/hospital-admin/audit-log?${params}`;
}

export async function fetchAdminAuditLog(filters) {
  const response = await apiRequest(auditLogPath(filters));
  const data = await response.json();
  if (!response.ok) throw new Error(data?.error || "Unable to load audit activity.");
  return { events: Array.isArray(data.events) ? data.events : [], pagination: data.pagination || {} };
}
