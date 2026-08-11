function toNumber(value) {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  const number = Number(value);

  return Number.isFinite(number) ? number : null;
}

function cleanString(value) {
  if (value === undefined || value === null) {
    return "";
  }

  return String(value).trim();
}

export function parseAssessment(body = {}) {
  const patient = {
    patientId: cleanString(body.patient?.patientId),
    patientName: cleanString(body.patient?.patientName),
    age: toNumber(body.patient?.age),
    gender: cleanString(body.patient?.gender),
    language: cleanString(body.patient?.language),
    notes: cleanString(body.patient?.notes),
    phone: cleanString(body.patient?.phone),
  };

  const vitals = {
    temperature: toNumber(body.vitals?.temperature),
    heartRate: toNumber(body.vitals?.heartRate),
    systolic: toNumber(body.vitals?.systolic),
    diastolic: toNumber(body.vitals?.diastolic),
    oxygen: toNumber(body.vitals?.oxygen),
    respiratoryRate: toNumber(body.vitals?.respiratoryRate),
  };

  const symptoms = Array.isArray(body.symptoms)
    ? body.symptoms.map((symptom) => ({
        id: cleanString(symptom.id),
        name: cleanString(symptom.name),
        present: symptom.present !== false,
        confidence: cleanString(symptom.confidence),
        duration: symptom.duration ?? null,
        severity: symptom.severity ?? null,
        attributes: symptom.attributes && typeof symptom.attributes === "object" ? symptom.attributes : {},
        evidence: symptom.evidence ?? null,
        assertionHistory: Array.isArray(symptom.assertionHistory) ? symptom.assertionHistory : [],
        correctionCount: Number.isInteger(symptom.correctionCount) ? symptom.correctionCount : 0,
        source: cleanString(symptom.source),
      }))
    : [];

  return {
    patient,
    vitals,
    symptoms,
  };
}
