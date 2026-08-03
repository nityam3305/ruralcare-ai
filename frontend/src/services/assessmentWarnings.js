export function calculateWarnings(vitals, symptoms) {
  const warnings = [];
  const oxygen = Number(vitals.oxygen);
  const temperature = Number(vitals.temperature);
  const heartRate = Number(vitals.heartRate);
  const respiratoryRate = Number(vitals.respiratoryRate);

  if (vitals.oxygen !== "" && Number.isFinite(oxygen) && oxygen < 90) {
    warnings.push({
      id: "critical-oxygen",
      severity: "critical",
      title: "Critical oxygen warning",
      reason: `SpO₂ is ${oxygen}%. Verify the measurement immediately.`,
      rule: "CRITICAL_LOW_OXYGEN",
    });
  } else if (vitals.oxygen !== "" && Number.isFinite(oxygen) && oxygen < 94) {
    warnings.push({
      id: "urgent-oxygen",
      severity: "urgent",
      title: "Reduced oxygen warning",
      reason: `SpO₂ is ${oxygen}%. Repeat the measurement and continue prompt assessment.`,
      rule: "URGENT_LOW_OXYGEN",
    });
  }

  if (vitals.temperature !== "" && Number.isFinite(temperature) && temperature >= 40) {
    warnings.push({
      id: "critical-temperature",
      severity: "critical",
      title: "Critical temperature warning",
      reason: `Temperature is ${temperature}°C. Verify the measurement immediately.`,
      rule: "CRITICAL_VERY_HIGH_TEMPERATURE",
    });
  } else if (vitals.temperature !== "" && Number.isFinite(temperature) && temperature >= 39) {
    warnings.push({
      id: "urgent-temperature",
      severity: "urgent",
      title: "High temperature warning",
      reason: `Temperature is ${temperature}°C and requires prompt review.`,
      rule: "URGENT_HIGH_TEMPERATURE",
    });
  }

  if (vitals.heartRate !== "" && Number.isFinite(heartRate) && heartRate > 130) {
    warnings.push({
      id: "critical-heart-rate",
      severity: "critical",
      title: "Critical heart-rate warning",
      reason: `Heart rate is ${heartRate} bpm. Verify the measurement immediately.`,
      rule: "CRITICAL_HIGH_HEART_RATE",
    });
  }

  if (
    vitals.respiratoryRate !== "" &&
    Number.isFinite(respiratoryRate) &&
    respiratoryRate > 30
  ) {
    warnings.push({
      id: "critical-respiratory-rate",
      severity: "critical",
      title: "Critical respiratory-rate warning",
      reason: `Respiratory rate is ${respiratoryRate}/min. Verify the measurement immediately.`,
      rule: "CRITICAL_HIGH_RESPIRATORY_RATE",
    });
  }

  const breathing = symptoms.find((symptom) =>
    symptom.name.toLowerCase().includes("breathing")
  );

  if (breathing && breathing.present !== false) {
    warnings.push({
      id: "breathing-difficulty",
      severity: "urgent",
      title:
        breathing.displayStatus === "confirmed"
          ? "Breathing difficulty reported"
          : "Breathing symptom requires verification",
      reason:
        breathing.displayStatus === "confirmed"
          ? "Breathing difficulty was confirmed and requires prompt assessment."
          : "Confirm whether breathing difficulty is currently present.",
      rule: "URGENT_BREATHING_DIFFICULTY",
    });
  }

  return warnings;
}
