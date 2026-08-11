import { getHospitalAssessmentAuditRecords } from "./auditService.js";
import { getHospitalAdministrativeAuditEvents, listHospitalStaff } from "./authService.js";
import { getCareOrderAuditEvents } from "./careOrderService.js";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const MAX_OFFSET = 100000;
const MAX_FILTER = 128;
const SAFE_EVENT_TYPES = new Set([
  "assessment_started", "assessment_completed", "doctor_review_submitted",
  "clinical_reasoning_completed", "clinical_reasoning_fallback",
  "staff_created", "staff_activated", "staff_deactivated", "hospital_profile_updated",
  "emergency_handoff_required", "emergency_handoff_initiated",
  "doctor_order_created", "doctor_order_cancelled", "nurse_task_completed", "nurse_task_unable", "nurse_task_escalated",
]);

function clean(value, limit = MAX_FILTER) {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

function timestamp(value) {
  const parsed = new Date(value || "");
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : null;
}

function actorProjection(staffId, directory, fallbackName = "") {
  const staff = directory.find((item) => item.staffId === staffId);
  return { userId: clean(staffId) || null, displayName: clean(staff?.displayName || fallbackName, 160) || null, role: clean(staff?.role, 40) || null };
}

function baseEvent({ id, timestamp: at, eventType, actor, subjectType, subjectId, assessmentId = null, patientId = null, summary, metadata = {} }) {
  return {
    id: clean(id, 160), timestamp: timestamp(at), eventType: SAFE_EVENT_TYPES.has(eventType) ? eventType : "administrative_activity",
    actor, subjectType: clean(subjectType, 60), subjectId: clean(subjectId, 160) || null,
    assessmentId: clean(assessmentId, 160) || null, patientId: clean(patientId, 160) || null,
    summary: clean(summary, 240), metadata,
  };
}

export function normalizeAdministrativeAuditEvent(event, directory = []) {
  const eventType = clean(event?.action || event?.eventType, 100);
  const targetStaffId = clean(event?.targetStaffId || event?.subjectId);
  const summaries = {
    staff_created: "Staff account created.", staff_activated: "Staff account activated.",
    staff_deactivated: "Staff account deactivated.", hospital_profile_updated: "Hospital profile updated.",
  };
  return baseEvent({
    id: event?.eventId || event?.id || `legacy-${eventType}-${event?.createdAt || event?.timestamp || "unknown"}`,
    timestamp: event?.createdAt || event?.timestamp, eventType,
    actor: actorProjection(clean(event?.actorStaffId || event?.actor?.userId), directory, event?.actor?.displayName),
    subjectType: eventType.startsWith("staff_") ? "staff" : "hospital",
    subjectId: targetStaffId || event?.hospitalId,
    summary: summaries[eventType] || "Administrative activity recorded.",
    metadata: targetStaffId ? { targetStaffId } : {},
  });
}

function assessmentEvents(record, directory) {
  const assessmentId = clean(record?.assessmentId);
  const patientId = clean(record?.patient?.patientId || record?.patientId);
  const createdActor = actorProjection(clean(record?.createdByStaffId || record?.audit?.staffId), directory);
  const common = { subjectType: "assessment", subjectId: assessmentId, assessmentId, patientId };
  const events = [];
  const createdAt = record?.createdAt || record?.audit?.savedAt;
  if (createdAt) events.push(baseEvent({
    ...common, id: `${assessmentId}:started`, timestamp: createdAt, eventType: "assessment_started", actor: createdActor,
    summary: "Clinical assessment recorded.", metadata: { deterministicPriority: record?.triageResult?.priority || null, emergencyInterruption: record?.emergencyInterruption === true },
  }));
  if (record?.clinicalReasoning || record?.aiMetadata) {
    const fallback = record?.aiAvailable !== true || record?.clinicalReasoning?.metadata?.fallbackUsed === true || record?.provider === "deterministic-fallback";
    events.push(baseEvent({
      ...common, id: `${assessmentId}:reasoning`, timestamp: record?.audit?.savedAt || createdAt,
      eventType: fallback ? "clinical_reasoning_fallback" : "clinical_reasoning_completed", actor: createdActor,
      summary: fallback ? "Clinical reasoning used deterministic fallback." : "Clinical reasoning completed.",
      metadata: {
        provider: clean(record?.aiMetadata?.provider || record?.provider, 80) || null,
        historyIncluded: record?.reasoningHistoryMetadata?.included === true,
        selectedHistoryCount: Number(record?.reasoningHistoryMetadata?.selectedAssessmentCount) || 0,
      },
    }));
  }
  if (record?.emergencyHandoff?.triggeredAt) events.push(baseEvent({
    ...common, id: `${assessmentId}:emergency-handoff`, timestamp: record.emergencyHandoff.initiatedAt || record.emergencyHandoff.triggeredAt,
    eventType: record.emergencyHandoff.status === "initiated" ? "emergency_handoff_initiated" : "emergency_handoff_required",
    actor: record.emergencyHandoff.status === "initiated"
      ? actorProjection(clean(record.emergencyHandoff.initiatedBy?.userId), directory)
      : createdActor,
    summary: record.emergencyHandoff.status === "initiated" ? "Emergency handoff marked as initiated." : "Emergency handoff required by deterministic safety rules.",
    metadata: { status: clean(record.emergencyHandoff.status, 40), reasonCodes: Array.isArray(record.emergencyHandoff.reasonCodes) ? record.emergencyHandoff.reasonCodes.map((code) => clean(code, 100)).filter(Boolean) : [] },
  }));
  if (record?.doctorReview?.reviewedAt) events.push(baseEvent({
    ...common, id: `${assessmentId}:doctor-review`, timestamp: record.doctorReview.reviewedAt,
    eventType: "doctor_review_submitted",
    actor: actorProjection(clean(record.doctorReview.doctorStaffId), directory, record.doctorReview.doctorName),
    summary: "Doctor review submitted.", metadata: { disposition: clean(record.doctorReview.disposition, 120) || null, finalPriority: clean(record.finalClinicalPriority || record.doctorReview.finalPriority, 40) || null },
  }));
  if (record?.workflowStatus === "completed" || record?.doctorReview?.reviewStatus === "completed") events.push(baseEvent({
    ...common, id: `${assessmentId}:completed`, timestamp: record?.completedAt || record?.doctorReview?.reviewedAt,
    eventType: "assessment_completed", actor: actorProjection(clean(record?.doctorReview?.doctorStaffId), directory, record?.doctorReview?.doctorName),
    summary: "Assessment completed after doctor review.", metadata: { finalPriority: clean(record.finalClinicalPriority || record?.doctorReview?.finalPriority || record?.triageResult?.priority, 40) || null },
  }));
  return events.filter((event) => event.timestamp && event.id);
}

function normalizedFilters(query = {}) {
  return {
    eventType: clean(query.eventType, 100), actor: clean(query.actor), assessmentId: clean(query.assessmentId),
    patientId: clean(query.patientId), search: clean(query.search), from: timestamp(query.from), to: timestamp(query.to),
    limit: Math.min(MAX_LIMIT, Math.max(1, Math.floor(Number(query.limit) || DEFAULT_LIMIT))),
    offset: Math.min(MAX_OFFSET, Math.max(0, Math.floor(Number(query.offset) || 0))),
  };
}

export async function getHospitalAuditLog(actor, query = {}) {
  const directory = listHospitalStaff(actor);
  const hospitalId = actor.hospitalId;
  const [assessmentRecords, administrativeEvents, careEvents] = await Promise.all([
    getHospitalAssessmentAuditRecords({ hospitalId }), Promise.resolve(getHospitalAdministrativeAuditEvents(actor)), getCareOrderAuditEvents(hospitalId),
  ]);
  const filters = normalizedFilters(query);
  const search = filters.search.toLowerCase();
  const events = [
    ...assessmentRecords.flatMap((record) => assessmentEvents(record, directory)),
    ...administrativeEvents.map((event) => normalizeAdministrativeAuditEvent(event, directory)),
    ...careEvents.map((event) => baseEvent({ id: `${event.orderId}:${event.eventType}:${event.timestamp}`, timestamp: event.timestamp,
      eventType: event.eventType, actor: actorProjection(event.actor?.userId, directory, event.actor?.displayName), subjectType: "care-order", subjectId: event.orderId,
      assessmentId: event.assessmentId, summary: event.eventType.replaceAll("_", " ") + ".", metadata: { orderType: event.orderType, status: event.status } })),
  ].filter((event) => event.timestamp).filter((event) => {
    if (filters.eventType && event.eventType !== filters.eventType) return false;
    if (filters.actor && ![event.actor.userId, event.actor.displayName].some((value) => String(value || "").toLowerCase().includes(filters.actor.toLowerCase()))) return false;
    if (filters.assessmentId && event.assessmentId !== filters.assessmentId) return false;
    if (filters.patientId && event.patientId !== filters.patientId) return false;
    if (filters.from && event.timestamp < filters.from) return false;
    if (filters.to && event.timestamp > filters.to) return false;
    if (search && ![event.eventType, event.summary, event.actor.userId, event.actor.displayName, event.subjectId, event.assessmentId, event.patientId]
      .some((value) => String(value || "").toLowerCase().includes(search))) return false;
    return true;
  }).sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  const page = events.slice(filters.offset, filters.offset + filters.limit);
  return {
    events: page, pagination: { limit: filters.limit, offset: filters.offset, returned: page.length, total: events.length,
      hasMore: filters.offset + page.length < events.length, nextOffset: filters.offset + page.length < events.length ? filters.offset + page.length : null },
    filters,
  };
}

export const ADMIN_AUDIT_LIMITS = Object.freeze({ defaultLimit: DEFAULT_LIMIT, maximumLimit: MAX_LIMIT, maximumOffset: MAX_OFFSET, maximumFilterLength: MAX_FILTER });
