export function calculateTriage({ symptoms = [], vitals = {} }) {
  const reasons = [];

  // Safely convert vital values to numbers
  const oxygen = Number(vitals.oxygen);
  const heartRate = Number(vitals.heartRate);
  const temperature = Number(vitals.temperature);
  const respiratoryRate = Number(vitals.respiratoryRate);

  // Convert symptom names to lowercase
  const symptomNames = symptoms.map((symptom) =>
    String(symptom.name || "").toLowerCase()
  );

  // -----------------------------------------
  // SYMPTOM DETECTION
  // -----------------------------------------

  const hasBreathingDifficulty = symptomNames.some(
    (symptom) =>
      symptom.includes("breathing difficulty") ||
      symptom.includes("difficulty breathing") ||
      symptom.includes("shortness of breath") ||
      symptom.includes("breathlessness")
  );

  const hasChestPain = symptomNames.some(
    (symptom) =>
      symptom.includes("chest pain") ||
      symptom.includes("chest discomfort")
  );

  const hasSevereBleeding = symptomNames.some(
    (symptom) =>
      symptom.includes("severe bleeding") ||
      symptom.includes("heavy bleeding")
  );

  const hasLossOfConsciousness = symptomNames.some(
    (symptom) =>
      symptom.includes("unconscious") ||
      symptom.includes("loss of consciousness") ||
      symptom.includes("fainted") ||
      symptom.includes("fainting")
  );

  const hasFever = symptomNames.some(
    (symptom) =>
      symptom.includes("fever") ||
      symptom.includes("high temperature")
  );

  const hasWeakness = symptomNames.some(
    (symptom) =>
      symptom.includes("weakness") ||
      symptom.includes("fatigue")
  );

  // -----------------------------------------
  // CRITICAL SAFETY RULES
  // -----------------------------------------

  // Very low oxygen saturation
  if (oxygen > 0 && oxygen < 90) {
    reasons.push(
      `Oxygen saturation is critically low at ${oxygen}%.`
    );
  }

  // Breathing difficulty + low oxygen
  if (hasBreathingDifficulty && oxygen > 0 && oxygen < 92) {
    reasons.push(
      "Breathing difficulty was reported alongside reduced oxygen saturation."
    );
  }

  // Chest pain + very high heart rate
  if (hasChestPain && heartRate > 120) {
    reasons.push(
      "Chest pain was reported together with an elevated heart rate."
    );
  }

  // Severe bleeding
  if (hasSevereBleeding) {
    reasons.push(
      "Severe bleeding was identified during symptom collection."
    );
  }

  // Loss of consciousness
  if (hasLossOfConsciousness) {
    reasons.push(
      "Loss of consciousness was reported during symptom collection."
    );
  }

  // Critical priority
  if (
    (oxygen > 0 && oxygen < 90) ||
    hasSevereBleeding ||
    hasLossOfConsciousness
  ) {
    return {
      priority: "Critical",
      reasons,
    };
  }

  // -----------------------------------------
  // URGENT SAFETY RULES
  // -----------------------------------------

  if (hasBreathingDifficulty) {
    reasons.push(
      "Breathing difficulty was identified during symptom collection."
    );
  }

  if (oxygen >= 90 && oxygen < 94) {
    reasons.push(
      `Oxygen saturation is below the usual target range at ${oxygen}%.`
    );
  }

  if (heartRate > 120) {
    reasons.push(
      `Heart rate is elevated at ${heartRate} bpm.`
    );
  }

  if (temperature >= 39) {
    reasons.push(
      `High temperature was recorded at ${temperature}°C.`
    );
  }

  if (respiratoryRate > 24) {
    reasons.push(
      `Respiratory rate is elevated at ${respiratoryRate}/min.`
    );
  }

  if (hasChestPain) {
    reasons.push(
      "Chest pain was reported during symptom collection."
    );
  }

  // Urgent priority
  if (
    hasBreathingDifficulty ||
    (oxygen >= 90 && oxygen < 94) ||
    heartRate > 120 ||
    temperature >= 39 ||
    respiratoryRate > 24 ||
    hasChestPain
  ) {
    return {
      priority: "Urgent",
      reasons,
    };
  }

  // -----------------------------------------
  // MODERATE RULES
  // -----------------------------------------

  if (hasFever) {
    reasons.push(
      "Fever was identified during symptom collection."
    );
  }

  if (hasWeakness) {
    reasons.push(
      "Weakness was reported by the patient."
    );
  }

  if (symptoms.length >= 3) {
    reasons.push(
      "Multiple symptoms were identified during the assessment."
    );
  }

  // Moderate priority
  if (
    hasFever ||
    hasWeakness ||
    symptoms.length >= 3
  ) {
    return {
      priority: "Moderate",
      reasons,
    };
  }

  // -----------------------------------------
  // LOW PRIORITY
  // -----------------------------------------

  reasons.push(
    "No immediate safety-critical red flags were identified."
  );

  return {
    priority: "Low",
    reasons,
  };
}