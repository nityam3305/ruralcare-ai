export const STAFF_ROLES = Object.freeze({ NURSE: "nurse", DOCTOR: "doctor", HOSPITAL_ADMIN: "hospital-admin" });

export function hasAllowedRole(user, allowedRoles = []) {
  return Boolean(user?.role) && (allowedRoles.length === 0 || allowedRoles.includes(user.role));
}

export function dashboardPathForRole(role) {
  return Object.values(STAFF_ROLES).includes(role) ? "/dashboard" : "/login";
}

export function welcomePrimaryAction(isAuthenticated) {
  return isAuthenticated
    ? { label: "Go to Dashboard", path: "/dashboard" }
    : { label: "Staff Sign In", path: "/login" };
}

export function staffDisplayName(user) {
  return typeof user?.displayName === "string" && user.displayName.trim()
    ? user.displayName.trim()
    : "Healthcare Worker";
}

export function roleDisplayName(role) {
  return {
    [STAFF_ROLES.NURSE]: "Nurse",
    [STAFF_ROLES.DOCTOR]: "Doctor",
    [STAFF_ROLES.HOSPITAL_ADMIN]: "Hospital Administrator",
  }[role] || "Healthcare Worker";
}

export function canViewCompletedAssessments(role) {
  return role === STAFF_ROLES.DOCTOR || role === STAFF_ROLES.HOSPITAL_ADMIN;
}

export function canManageStaff(role) {
  return role === STAFF_ROLES.HOSPITAL_ADMIN;
}

export function canViewAdminAuditLog(role) {
  return role === STAFF_ROLES.HOSPITAL_ADMIN;
}
