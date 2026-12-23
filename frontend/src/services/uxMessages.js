const SAFE_MESSAGES = Object.freeze({
  history: "Unable to load completed assessments. Please try again.",
  assessment: "Unable to load assessment details. Please try again.",
  activity: "Unable to load hospital activity. Please try again.",
  staff: "Unable to complete the staff action. Please try again.",
  clinical: "Unable to connect. Your assessment remains available for review.",
});

export function safeUxError(area = "clinical") {
  return SAFE_MESSAGES[area] || SAFE_MESSAGES.clinical;
}

export function formatClinicalFieldName(value) {
  const labels = {
    temperature: "Temperature",
    heartRate: "Heart rate",
    respiratoryRate: "Respiratory rate",
    oxygenSaturation: "SpO₂",
    systolicBP: "Systolic blood pressure",
    diastolicBP: "Diastolic blood pressure",
    bloodPressureSystolic: "Systolic blood pressure",
    bloodPressureDiastolic: "Diastolic blood pressure",
    frequency: "Frequency",
    bloodPresent: "Blood present",
  };
  if (labels[value]) return labels[value];
  return String(value || "Clinical detail")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/^./, (character) => character.toUpperCase());
}

export function formatClinicalValue(key, value) {
  if (value === undefined || value === null || value === "") return "Not recorded";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  const units = {
    temperature: " °C",
    heartRate: " bpm",
    respiratoryRate: " breaths/min",
    oxygenSaturation: "%",
    systolicBP: " mmHg",
    diastolicBP: " mmHg",
    bloodPressureSystolic: " mmHg",
    bloodPressureDiastolic: " mmHg",
  };
  if (typeof value === "object") {
    if (value.kind === "qualitative" && value.value) return String(value.value);
    return Object.entries(value)
      .map(([field, fieldValue]) => `${formatClinicalFieldName(field)}: ${formatClinicalValue(field, fieldValue)}`)
      .join(" · ");
  }
  return `${value}${units[key] || ""}`;
}

export function formatClinicalTimestamp(value) {
  if (!value) return "Not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not recorded" : date.toLocaleString("en-IN");
}
