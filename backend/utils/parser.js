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
    patientName: cleanString(body.patient?.patientName),
    age: toNumber(body.patient?.age),
    gender: cleanString(body.patient?.gender),
    language: cleanString(body.patient?.language),
    notes: cleanString(body.patient?.notes),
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
        name: cleanString(symptom.name),
        confidence: cleanString(symptom.confidence),
      }))
    : [];

  return {
    patient,
    vitals,
    symptoms,
  };
}