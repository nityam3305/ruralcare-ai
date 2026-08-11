export const VITAL_FIELDS = Object.freeze([
  "temperature", "heartRate", "systolic", "diastolic", "oxygen", "respiratoryRate",
]);

export function emptyVitals() {
  return Object.fromEntries(VITAL_FIELDS.map((field) => [field, ""]));
}

export function initializeVitalEntry({ raw, committed, legacyVitals } = {}) {
  const fallback = legacyVitals && typeof legacyVitals === "object" ? legacyVitals : {};
  return {
    raw: { ...emptyVitals(), ...fallback, ...(raw && typeof raw === "object" ? raw : {}) },
    committed: { ...emptyVitals(), ...fallback, ...(committed && typeof committed === "object" ? committed : {}) },
  };
}

export function editVital(raw, field, value) {
  if (!VITAL_FIELDS.includes(field)) return raw;
  return { ...raw, [field]: value };
}

export function commitVital(committed, raw, field) {
  if (!VITAL_FIELDS.includes(field)) return committed;
  return { ...committed, [field]: raw?.[field] ?? "" };
}

export function commitAllVitals(raw) {
  return { ...emptyVitals(), ...(raw && typeof raw === "object" ? raw : {}) };
}
