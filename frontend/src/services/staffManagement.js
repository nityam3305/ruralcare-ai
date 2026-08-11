import { apiRequest } from "./apiClient.js";

async function read(response, fallback) {
  const data = await response.json();
  if (!response.ok) throw new Error(data?.error || fallback);
  return data;
}

export async function fetchStaff() {
  return (await read(await apiRequest("/api/hospital-admin/staff"), "Unable to load staff.")).staff || [];
}

export async function createStaff(input) {
  return (await read(await apiRequest("/api/hospital-admin/staff", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
  }), "Unable to create staff account.")).staff;
}

export async function setStaffActive(staffId, active) {
  const cleanId = String(staffId || "").trim();
  if (!cleanId) throw new Error("Staff ID is required.");
  return (await read(await apiRequest(`/api/hospital-admin/staff/${encodeURIComponent(cleanId)}/status`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active }),
  }), "Unable to update staff status.")).staff;
}

export async function fetchHospitalProfile() {
  return (await read(await apiRequest("/api/hospital-admin/hospital"), "Unable to load hospital profile.")).hospital;
}

export async function saveHospitalProfile(profile) {
  return (await read(await apiRequest("/api/hospital-admin/hospital", {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(profile),
  }), "Unable to save hospital profile.")).hospital;
}
