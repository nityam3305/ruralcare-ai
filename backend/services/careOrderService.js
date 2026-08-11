import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { getAssessmentById } from "./auditService.js";

export const ORDER_TYPES = Object.freeze(["medication", "injection", "iv-fluid", "blood-product", "repeat-vital", "specimen-collection", "general-nursing"]);
const SCHEDULE_KINDS = new Set(["once", "scheduled", "as-directed"]);
const PRIORITIES = new Set(["routine", "time-sensitive"]);
const TERMINAL = new Set(["completed", "unable", "escalated", "cancelled"]);
let queue = Promise.resolve();

function filePath() { return process.env.RURALCARE_CARE_ORDER_DATA_FILE?.trim() || path.resolve("backend/data/careOrders.json"); }
function clean(value, limit) { return typeof value === "string" ? value.trim().slice(0, limit) : ""; }
async function read() { try { const data = JSON.parse(await fs.readFile(filePath(), "utf8")); return Array.isArray(data) ? data : []; } catch (error) { if (error.code === "ENOENT") return []; throw error; } }
async function write(records) { const target = filePath(); await fs.mkdir(path.dirname(target), { recursive: true }); const temporary = `${target}.tmp`; await fs.writeFile(temporary, JSON.stringify(records, null, 2), "utf8"); await fs.rename(temporary, target); }
function mutate(operation) { const result = queue.then(operation); queue = result.catch(() => undefined); return result; }
function actor(auth) { return { userId: auth.staffId, displayName: auth.displayName, role: auth.role }; }
function error(code, status, message) { const value = new Error(message); value.code = code; value.status = status; return value; }

export function deriveTaskTiming(order, now = Date.now()) {
  if (order.status !== "active") return order.status;
  if (!order.schedule?.dueAt) return null;
  const due = Date.parse(order.schedule.dueAt);
  if (!Number.isFinite(due)) return null;
  const difference = due - now;
  if (difference < 0) return "overdue";
  if (difference <= 15 * 60 * 1000) return "due";
  return "upcoming";
}

export function validateOrderInput(input) {
  const errors = [];
  if (!ORDER_TYPES.includes(input?.orderType)) errors.push("Invalid order type.");
  if (!clean(input?.title, 160)) errors.push("Title is required.");
  if (!clean(input?.instructions, 2000)) errors.push("Instructions are required.");
  const kind = input?.schedule?.kind;
  if (!SCHEDULE_KINDS.has(kind)) errors.push("Invalid schedule kind.");
  if (kind === "scheduled" && !Number.isFinite(Date.parse(input?.schedule?.dueAt || ""))) errors.push("A valid due time is required.");
  if (!PRIORITIES.has(input?.priority || "routine")) errors.push("Invalid order priority.");
  if (["medication", "injection"].includes(input?.orderType)) {
    if (!clean(input?.medicationName, 160)) errors.push("Medication name is required.");
    if (!clean(input?.dose, 120)) errors.push("Doctor-entered dose is required.");
    if (!clean(input?.route, 120)) errors.push("Doctor-entered route is required.");
  }
  for (const [field, limit] of [["title",160],["instructions",2000],["medicationName",160],["dose",120],["route",120]]) {
    if (typeof input?.[field] === "string" && input[field].trim().length > limit) errors.push(`${field} is too long.`);
  }
  return { valid: errors.length === 0, errors };
}

export async function createCareOrder(input, auth) {
  if (auth.role !== "doctor") throw error("FORBIDDEN", 403, "Access denied.");
  const validation = validateOrderInput(input); if (!validation.valid) throw error("INVALID_ORDER", 400, validation.errors.join(" "));
  const assessment = await getAssessmentById(clean(input.assessmentId, 160), { hospitalId: auth.hospitalId });
  if (!assessment) throw error("NOT_FOUND", 404, "Assessment not found.");
  if (assessment.workflowStatus === "completed") throw error("ASSESSMENT_COMPLETED", 409, "New orders cannot be added to a completed assessment.");
  return mutate(async () => {
    const records = await read(); const key = clean(input.idempotencyKey, 160);
    const existing = key && records.find((item) => item.hospitalId === auth.hospitalId && item.idempotencyKey === key);
    if (existing) return { order: existing, replay: true };
    const now = new Date().toISOString();
    const order = {
      id: `order-${crypto.randomUUID()}`, hospitalId: auth.hospitalId, assessmentId: assessment.assessmentId,
      patientId: assessment.patient?.patientId || null, patient: { patientName: assessment.patient?.patientName || "Unknown Patient" },
      orderType: input.orderType, title: clean(input.title,160), instructions: clean(input.instructions,2000),
      medicationName: clean(input.medicationName,160) || null, dose: clean(input.dose,120) || null, route: clean(input.route,120) || null,
      schedule: { kind: input.schedule.kind, dueAt: input.schedule.kind === "scheduled" ? new Date(input.schedule.dueAt).toISOString() : null, intervalMinutes: null },
      priority: input.priority || "routine", requiresDoubleCheck: input.orderType === "blood-product" ? true : input.requiresDoubleCheck === true,
      status: "active", orderedBy: actor(auth), createdAt: now, cancelledAt: null, cancelledBy: null,
      execution: null, idempotencyKey: key || null,
      auditEvents: [{ eventType: "doctor_order_created", actor: actor(auth), timestamp: now, status: "active" }],
    };
    records.push(order); await write(records); return { order, replay: false };
  });
}

export async function listCareOrders(auth, { history = false } = {}) {
  const records = (await read()).filter((item) => item.hospitalId === auth.hospitalId && (history || item.status === "active"));
  return records.map((order) => ({ ...order, taskTiming: deriveTaskTiming(order) })).sort((a,b) => (a.schedule.dueAt || "9999").localeCompare(b.schedule.dueAt || "9999"));
}

export async function cancelCareOrder(orderId, auth) {
  if (auth.role !== "doctor") throw error("FORBIDDEN",403,"Access denied.");
  return mutate(async () => { const records = await read(); const index = records.findIndex((item) => item.id === orderId && item.hospitalId === auth.hospitalId);
    if (index < 0) throw error("NOT_FOUND",404,"Order not found."); const order = records[index];
    if (order.status === "cancelled") return { order, replay: true }; if (order.status !== "active") throw error("ORDER_FINAL",409,"Finalized order cannot be cancelled.");
    const now=new Date().toISOString(); records[index]={...order,status:"cancelled",cancelledAt:now,cancelledBy:actor(auth),auditEvents:[...(order.auditEvents||[]),{eventType:"doctor_order_cancelled",actor:actor(auth),timestamp:now,status:"cancelled"}]}; await write(records); return {order:records[index],replay:false}; });
}

export async function updateCareTask(orderId, input, auth) {
  if (auth.role !== "nurse") throw error("FORBIDDEN",403,"Access denied.");
  const action = clean(input?.action,40); if (!["completed","unable","escalated"].includes(action)) throw error("INVALID_ACTION",400,"Invalid task action.");
  return mutate(async () => { const records=await read(); const index=records.findIndex((item)=>item.id===orderId&&item.hospitalId===auth.hospitalId);
    if(index<0) throw error("NOT_FOUND",404,"Order not found."); const order=records[index];
    if(order.status===action) return {order,replay:true}; if(order.status!=="active") throw error("ORDER_FINAL",409,"This task is no longer active.");
    if(order.requiresDoubleCheck&&action==="completed"&&input?.doubleCheckAcknowledged!==true) throw error("DOUBLE_CHECK_REQUIRED",400,"Double-check acknowledgement is required.");
    const now=new Date().toISOString(); const eventType={completed:"nurse_task_completed",unable:"nurse_task_unable",escalated:"nurse_task_escalated"}[action];
    records[index]={...order,status:action,execution:{status:action,recordedAt:now,recordedBy:actor(auth),note:clean(input?.note,500)||null,doubleCheckAcknowledged:order.requiresDoubleCheck?input?.doubleCheckAcknowledged===true:null,measuredValue:clean(input?.measuredValue,120)||null},auditEvents:[...(order.auditEvents||[]),{eventType,actor:actor(auth),timestamp:now,status:action}]}; await write(records); return {order:records[index],replay:false}; });
}

export async function getCareOrderAuditEvents(hospitalId) { return (await read()).filter((item)=>item.hospitalId===hospitalId).flatMap((item)=>(item.auditEvents||[]).map((event)=>({...event,orderId:item.id,assessmentId:item.assessmentId,orderType:item.orderType}))); }
