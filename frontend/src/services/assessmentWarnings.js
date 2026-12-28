const CRITICAL_SYMPTOM_KEYWORDS = [
  "chest pain", "loss of consciousness", "unconscious", "seizure",
  "severe bleeding", "confusion", "stroke", "blue lips", "cyanosis",
];

function recorded(value) {
  return value !== "" && value !== null && value !== undefined && Number.isFinite(Number(value));
}

function presentSymptomText(symptoms = []) {
  return symptoms
    .filter((symptom) => symptom && symptom.present !== false)
    .map((symptom) => `${symptom.id || ""} ${symptom.name || ""}`.trim().toLowerCase());
}

function warning(id, title, observedValue, unit, operator, threshold) {
  return {
    id, rule: id, severity: "critical", title, observedValue, unit, operator, threshold,
    reason: `${title}: ${observedValue}${unit || ""} (${operator} ${threshold}${unit || ""}).`,
  };
}

export function calculateCriticalWarnings(vitals = {}, symptoms = []) {
  const results = [];
  const oxygen = Number(vitals.oxygen);
  const temperature = Number(vitals.temperature);
  const heartRate = Number(vitals.heartRate);
  const respiratoryRate = Number(vitals.respiratoryRate);
  const systolic = Number(vitals.systolic);
  const symptomText = presentSymptomText(symptoms);
  const suddenSevereHeadache = (symptoms || []).some((symptom) => symptom && symptom.present !== false &&
    symptom.confirmed !== false && !["rejected", "removed"].includes(String(symptom.verificationStatus || "").toLowerCase()) &&
    (String(symptom.id || "").toLowerCase() === "headache" || String(symptom.name || "").toLowerCase() === "headache") &&
    String(symptom.severity || "").toLowerCase() === "severe" && symptom.attributes?.suddenOnset === true);
  const breathing = symptomText.some((text) =>
    text.includes("breathing_difficulty") || text.includes("breathing difficulty") ||
    text.includes("difficulty breathing") || text.includes("shortness of breath") || text.includes("breathlessness")
  );

  if (recorded(vitals.oxygen) && oxygen < 90) results.push(warning("CRITICAL_LOW_OXYGEN", "Critically low oxygen saturation", oxygen, "%", "<", 90));
  if (breathing && recorded(vitals.oxygen) && oxygen < 94) results.push(warning("CRITICAL_BREATHING_WITH_LOW_OXYGEN", "Breathing difficulty with reduced oxygen", oxygen, "%", "<", 94));
  if (recorded(vitals.respiratoryRate) && respiratoryRate > 30) results.push(warning("CRITICAL_HIGH_RESPIRATORY_RATE", "Critically elevated respiratory rate", respiratoryRate, "/min", ">", 30));
  if (recorded(vitals.systolic) && systolic < 90) results.push(warning("CRITICAL_LOW_SYSTOLIC_BP", "Critically low systolic blood pressure", systolic, " mmHg", "<", 90));
  if (recorded(vitals.heartRate) && heartRate > 130) results.push(warning("CRITICAL_HIGH_HEART_RATE", "Critically elevated heart rate", heartRate, " bpm", ">", 130));
  if (recorded(vitals.heartRate) && heartRate < 40) results.push(warning("CRITICAL_LOW_HEART_RATE", "Critically low heart rate", heartRate, " bpm", "<", 40));
  if (recorded(vitals.temperature) && temperature >= 40) results.push(warning("CRITICAL_VERY_HIGH_TEMPERATURE", "Critical hyperthermia", temperature, "°C", ">=", 40));
  if (recorded(vitals.temperature) && temperature < 35) results.push(warning("CRITICAL_VERY_LOW_TEMPERATURE", "Critical hypothermia", temperature, "°C", "<", 35));

  const matched = CRITICAL_SYMPTOM_KEYWORDS.filter((keyword) =>
    symptomText.some((text) => text.includes(keyword))
  );
  if (matched.length) results.push(warning("CRITICAL_RED_FLAG_SYMPTOM", "Critical warning symptom", matched.join(", "), "", "contains", "configured critical symptom list"));
  if (suddenSevereHeadache) results.push(warning("CRITICAL_SUDDEN_SEVERE_HEADACHE", "Sudden severe headache", "Severe headache with sudden onset", "", "reported", "severe and sudden onset"));
  return results;
}

export function calculateWarnings(vitals, symptoms) {
  const warnings = calculateCriticalWarnings(vitals, symptoms);
  const oxygen = Number(vitals?.oxygen);
  const temperature = Number(vitals?.temperature);
  if (recorded(vitals?.oxygen) && oxygen >= 90 && oxygen < 94) warnings.push({ id: "urgent-oxygen", severity: "urgent", title: "Reduced oxygen warning", reason: `SpO₂ is ${oxygen}%. Repeat the measurement and continue prompt assessment.`, rule: "URGENT_LOW_OXYGEN" });
  if (recorded(vitals?.temperature) && temperature >= 39 && temperature < 40) warnings.push({ id: "urgent-temperature", severity: "urgent", title: "High temperature warning", reason: `Temperature is ${temperature}°C and requires prompt review.`, rule: "URGENT_HIGH_TEMPERATURE" });
  const breathing = (symptoms || []).find((symptom) => symptom?.present !== false && `${symptom.id || ""} ${symptom.name || ""}`.toLowerCase().includes("breathing"));
  if (breathing) warnings.push({ id: "breathing-difficulty", severity: "urgent", title: breathing.displayStatus === "confirmed" ? "Breathing difficulty reported" : "Breathing symptom requires verification", reason: breathing.displayStatus === "confirmed" ? "Breathing difficulty was confirmed and requires prompt assessment." : "Confirm whether breathing difficulty is currently present.", rule: "URGENT_BREATHING_DIFFICULTY" });
  return warnings;
}
