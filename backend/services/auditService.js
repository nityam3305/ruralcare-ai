import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";

const currentFile = fileURLToPath(import.meta.url);
const currentDirectory = path.dirname(currentFile);

function storagePaths() {
  const configured = typeof process.env.RURALCARE_ASSESSMENT_DATA_FILE === "string"
    ? process.env.RURALCARE_ASSESSMENT_DATA_FILE.trim() : "";
  const dataFile = configured || path.resolve(currentDirectory, "../data/assessments.json");
  const directory = path.dirname(dataFile);
  const extension = path.extname(dataFile) || ".json";
  const base = path.basename(dataFile, extension);
  return {
    directory,
    dataFile,
    backupFile: path.join(directory, `${base}.backup${extension}`),
    tempFile: path.join(directory, `${base}.tmp${extension}`),
  };
}

/*
  All mutations are chained through this queue.

  This prevents two simultaneous requests from reading
  the same old data and overwriting one another.
*/
let writeQueue = Promise.resolve();

function cleanId(value) {
  return typeof value === "string" ? value.trim() : "";
}

function legacyHospitalId() {
  const configured = cleanId(process.env.RURALCARE_LEGACY_ASSESSMENT_HOSPITAL_ID);
  return configured || (process.env.NODE_ENV === "production" ? "" : "demo-hospital");
}

function recordHospitalId(record) {
  return cleanId(record?.hospitalId) || legacyHospitalId();
}

export function assessmentBelongsToHospital(record, hospitalId) {
  const scopedHospitalId = cleanId(hospitalId);
  return Boolean(scopedHospitalId) && recordHospitalId(record) === scopedHospitalId;
}

function requireHospitalId(value) {
  const hospitalId = cleanId(value);
  if (!hospitalId) throw new Error("Hospital scope is required.");
  return hospitalId;
}

function normalizeLimit(value) {
  const numericValue = Number(value);

  if (!Number.isFinite(numericValue)) {
    return 100;
  }

  return Math.min(
    500,
    Math.max(1, Math.floor(numericValue))
  );
}

function normalizeText(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

async function ensureStorage() {
  const { directory, dataFile } = storagePaths();
  await fs.mkdir(directory, {
    recursive: true,
  });

  try {
    await fs.access(dataFile);
  } catch {
    await fs.writeFile(
      dataFile,
      "[]",
      "utf8"
    );
  }
}

async function parseAssessmentFile(filePath) {
  const content = await fs.readFile(
    filePath,
    "utf8"
  );

  const parsed = JSON.parse(content);

  if (!Array.isArray(parsed)) {
    throw new Error(
      "Assessment storage must contain a JSON array."
    );
  }

  return parsed;
}

async function restoreFromBackup() {
  const { backupFile } = storagePaths();
  try {
    const backupRecords =
      await parseAssessmentFile(
        backupFile
      );

    await atomicWrite(
      backupRecords,
      {
        createBackup: false,
      }
    );

    console.warn(
      "Assessment storage was restored from backup."
    );

    return backupRecords;
  } catch {
    return null;
  }
}

async function readDatabase() {
  const { directory, dataFile } = storagePaths();
  await ensureStorage();

  try {
    return await parseAssessmentFile(
      dataFile
    );
  } catch (error) {
    console.error(
      "Assessment storage could not be read:",
      error.message
    );

    const restored =
      await restoreFromBackup();

    if (restored) {
      return restored;
    }

    /*
      Do not silently destroy a corrupt file.
      Rename it so it can still be inspected later.
    */
    const corruptedFile = path.join(
      directory,
      `assessments.corrupt-${Date.now()}.json`
    );

    try {
      await fs.rename(
        dataFile,
        corruptedFile
      );
    } catch {
      // Ignore rename failure.
    }

    await fs.writeFile(
      dataFile,
      "[]",
      "utf8"
    );

    console.warn(
      "A new empty assessment storage file was created."
    );

    return [];
  }
}

async function atomicWrite(
  records,
  {
    createBackup = true,
  } = {}
) {
  await ensureStorage();
  const { dataFile, backupFile, tempFile } = storagePaths();

  const serialized = JSON.stringify(
    records,
    null,
    2
  );

  /*
    Keep the previous valid file as a backup.
  */
  if (createBackup) {
    try {
      await fs.copyFile(
        dataFile,
        backupFile
      );
    } catch {
      // The primary file may not exist yet.
    }
  }

  /*
    Write to a temporary file first.
    The final rename is atomic on normal local filesystems.
  */
  await fs.writeFile(
    tempFile,
    serialized,
    "utf8"
  );

  await fs.rename(
    tempFile,
    dataFile
  );
}

function queueMutation(operation) {
  const queuedOperation =
    writeQueue.then(operation);

  /*
    Keep the queue alive even if one write fails.
  */
  writeQueue = queuedOperation.catch(
    () => undefined
  );

  return queuedOperation;
}

export async function saveAssessment(
  assessment
) {
  if (
    !assessment ||
    typeof assessment !== "object" ||
    Array.isArray(assessment)
  ) {
    throw new Error(
      "Assessment must be a valid object."
    );
  }

  if (!assessment.assessmentId) {
    throw new Error(
      "Assessment ID is required before persistence."
    );
  }
  requireHospitalId(assessment.hospitalId);

  return queueMutation(async () => {
    const records =
      await readDatabase();

    const existingIndex =
      records.findIndex(
        (record) =>
          record.assessmentId ===
          assessment.assessmentId
      );

    /*
      Saving the same assessment ID updates the existing
      record instead of creating an accidental duplicate.
    */
    if (existingIndex >= 0) {
      if (!assessmentBelongsToHospital(records[existingIndex], assessment.hospitalId)) {
        throw new Error("Assessment ownership conflict.");
      }
      records[existingIndex] =
        assessment;
    } else {
      records.push(assessment);
    }

    await atomicWrite(records);

    return assessment;
  });
}

export async function getAssessments({
  limit = 100,
  priority,
  search,
  hospitalId,
} = {}) {
  const scopedHospitalId = requireHospitalId(hospitalId);
  const records =
    await readDatabase();

  const normalizedPriority =
    normalizeText(priority);

  const normalizedSearch =
    normalizeText(search);

  let filteredRecords = records.filter(
    (record) => assessmentBelongsToHospital(record, scopedHospitalId)
  );

  if (normalizedPriority) {
    filteredRecords =
      filteredRecords.filter(
        (record) =>
          normalizeText(
            record?.triageResult?.priority
          ) === normalizedPriority
      );
  }

  if (normalizedSearch) {
    filteredRecords =
      filteredRecords.filter(
        (record) => {
          const patientName =
            normalizeText(
              record?.patient?.patientName
            );

          const assessmentId =
            normalizeText(
              record?.assessmentId
            );

          const language =
            normalizeText(
              record?.patient?.language
            );

          return (
            patientName.includes(
              normalizedSearch
            ) ||
            assessmentId.includes(
              normalizedSearch
            ) ||
            language.includes(
              normalizedSearch
            )
          );
        }
      );
  }

  return filteredRecords
    .sort((first, second) => {
      const firstDate =
        new Date(
          first.createdAt || 0
        ).getTime();

      const secondDate =
        new Date(
          second.createdAt || 0
        ).getTime();

      return secondDate - firstDate;
    })
    .slice(
      0,
      normalizeLimit(limit)
    );
}

export async function getAssessmentById(
  assessmentId,
  { hospitalId } = {}
) {
  const scopedHospitalId = requireHospitalId(hospitalId);
  const normalizedId =
    String(assessmentId ?? "").trim();

  if (!normalizedId) {
    return null;
  }

  const records =
    await readDatabase();

  return (
    records.find(
      (record) =>
        record.assessmentId === normalizedId &&
        assessmentBelongsToHospital(record, scopedHospitalId)
    ) || null
  );
}

export async function deleteAssessment(
  assessmentId,
  { hospitalId } = {}
) {
  const scopedHospitalId = requireHospitalId(hospitalId);
  const normalizedId =
    String(assessmentId ?? "").trim();

  if (!normalizedId) {
    return false;
  }

  return queueMutation(async () => {
      const records =
      await readDatabase();

    const filteredRecords =
      records.filter(
        (record) =>
          record.assessmentId !== normalizedId ||
          !assessmentBelongsToHospital(record, scopedHospitalId)
      );

    if (
      filteredRecords.length ===
      records.length
    ) {
      return false;
    }

    await atomicWrite(
      filteredRecords
    );

    return true;
  });
}

export async function clearAssessments() {
  return queueMutation(async () => {
    await atomicWrite([]);

    return true;
  });
}

export async function getAssessmentStatistics({ hospitalId } = {}) {
  const scopedHospitalId = requireHospitalId(hospitalId);
  const records =
    await readDatabase();

  const scopedRecords = records.filter(
    (record) => assessmentBelongsToHospital(record, scopedHospitalId)
  );

  const today =
    new Date()
      .toISOString()
      .slice(0, 10);

  const todayRecords =
    scopedRecords.filter((record) =>
      String(
        record?.createdAt || ""
      ).startsWith(today)
    );

  const prioritiesToday = {
    Critical: 0,
    Urgent: 0,
    Moderate: 0,
    Low: 0,
  };

  const languageCounts = {};

  let totalProcessingTime = 0;
  let totalAIProcessingTime = 0;
  let aiSuccessCount = 0;

  for (const record of todayRecords) {
    const priority =
      record?.triageResult?.priority;

    if (
      Object.prototype.hasOwnProperty.call(
        prioritiesToday,
        priority
      )
    ) {
      prioritiesToday[priority] += 1;
    }

    const language =
      String(
        record?.patient?.language ||
        "Unknown"
      ).trim();

    languageCounts[language] =
      (languageCounts[language] || 0) +
      1;

    totalProcessingTime +=
      Number(
        record?.assessmentTrace
          ?.totalProcessingTimeMs
      ) || 0;

    totalAIProcessingTime +=
      Number(
        record?.assessmentTrace
          ?.aiReview?.durationMs
      ) || 0;

    if (record?.aiAvailable === true) {
      aiSuccessCount += 1;
    }
  }

  const todayCount =
    todayRecords.length;

  const averageProcessingTimeMs =
    todayCount > 0
      ? Number(
          (
            totalProcessingTime /
            todayCount
          ).toFixed(2)
        )
      : 0;

  const averageAIProcessingTimeMs =
    todayCount > 0
      ? Number(
          (
            totalAIProcessingTime /
            todayCount
          ).toFixed(2)
        )
      : 0;

  const aiSuccessRate =
    todayCount > 0
      ? Number(
          (
            (aiSuccessCount /
              todayCount) *
            100
          ).toFixed(1)
        )
      : 0;

  return {
    totalAssessments:
      scopedRecords.length,

    assessmentsToday:
      todayCount,

    prioritiesToday,

    languagesToday:
      languageCounts,

    averageProcessingTimeMs,

    averageAIProcessingTimeMs,

    aiSuccessRate,

    storage: {
      type: "local-json",
      dataFile:
        "backend/data/assessments.json",
      productionReady: false,
    },
  };
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().filter((key) => !["idempotencyKey", "hospitalId", "createdByStaffId"].includes(key))
      .map((key) => [key, stableValue(value[key])]));
  }
  return value;
}

export function createAssessmentFingerprint(payload) {
  return crypto.createHash("sha256").update(JSON.stringify(stableValue(payload || {}))).digest("hex");
}

export function validIdempotencyKey(value) {
  return /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/.test(cleanId(value));
}

export async function getIdempotentAssessment({ key, fingerprint, hospitalId, staffId } = {}) {
  if (!validIdempotencyKey(key)) return { status: "none", assessment: null };
  const scopedHospitalId = requireHospitalId(hospitalId);
  const records = await readDatabase();
  const match = records.find((record) => assessmentBelongsToHospital(record, scopedHospitalId) && record?.idempotency?.key === key);
  if (!match) return { status: "none", assessment: null };
  const compatible = match.idempotency.fingerprint === fingerprint && cleanId(match.idempotency.staffId) === cleanId(staffId);
  return { status: compatible ? "match" : "conflict", assessment: compatible ? match : null };
}

export async function saveIdempotentAssessment(assessment, { key, fingerprint, hospitalId, staffId } = {}) {
  if (!validIdempotencyKey(key)) return { assessment: await saveAssessment(assessment), replay: false };
  const scopedHospitalId = requireHospitalId(hospitalId);
  return queueMutation(async () => {
    const records = await readDatabase();
    const existing = records.find((record) => assessmentBelongsToHospital(record, scopedHospitalId) && record?.idempotency?.key === key);
    if (existing) {
      if (existing.idempotency.fingerprint !== fingerprint || cleanId(existing.idempotency.staffId) !== cleanId(staffId)) {
        const error = new Error("Idempotency key was already used for a different assessment submission.");
        error.code = "IDEMPOTENCY_CONFLICT";
        throw error;
      }
      return { assessment: existing, replay: true };
    }
    const record = { ...assessment, idempotency: { key, fingerprint, staffId: cleanId(staffId), createdAt: new Date().toISOString() } };
    records.push(record);
    await atomicWrite(records);
    return { assessment: record, replay: false };
  });
}

const PATIENT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{5,63}$/;

function recordPatientId(record) {
  return cleanId(record?.patient?.patientId || record?.patientId);
}

function cleanPhone(value) {
  return String(value ?? "").trim().slice(0, 30);
}

function patientSnapshot(record) {
  return {
    patientId: recordPatientId(record),
    patientName: cleanId(record?.patient?.patientName),
    age: record?.patient?.age ?? null,
    gender: cleanId(record?.patient?.gender),
    language: cleanId(record?.patient?.language),
    phone: cleanPhone(record?.patient?.phone),
  };
}

function historySummary(record) {
  const symptoms = Array.isArray(record?.symptoms)
    ? record.symptoms.filter((symptom) => symptom?.present === true).map((symptom) => ({
        id: cleanId(symptom?.id),
        name: cleanId(symptom?.name),
        duration: symptom?.duration ?? null,
        severity: symptom?.severity ?? null,
      })).filter((symptom) => symptom.id || symptom.name).slice(0, 8)
    : [];
  const vitals = record?.vitals && typeof record.vitals === "object"
    ? Object.fromEntries(Object.entries(record.vitals).filter(([, value]) => value !== null && value !== undefined && value !== ""))
    : {};
  return {
    assessmentId: cleanId(record?.assessmentId),
    workflowStatus: "completed",
    completedAt: record?.completedAt || record?.doctorReview?.reviewedAt || null,
    finalPriority: record?.finalClinicalPriority || record?.doctorReview?.finalPriority || record?.triageResult?.priority || null,
    symptoms,
    vitals,
    doctorReview: {
      disposition: record?.doctorReview?.disposition || null,
      summary: String(record?.doctorReview?.notes || record?.doctorReview?.summary || "").trim().slice(0, 240) || null,
    },
  };
}

export function isValidPatientId(value) {
  return PATIENT_ID_PATTERN.test(cleanId(value));
}

export async function resolvePatientContext(patient, { hospitalId } = {}) {
  const scopedHospitalId = requireHospitalId(hospitalId);
  const requestedId = cleanId(patient?.patientId);
  const records = await readDatabase();
  const scopedRecords = records.filter((record) => assessmentBelongsToHospital(record, scopedHospitalId));
  let patientId = requestedId;
  if (patientId) {
    if (!isValidPatientId(patientId) || !scopedRecords.some((record) => recordPatientId(record) === patientId)) {
      const error = new Error("Patient identity was not found in this hospital.");
      error.code = "PATIENT_ID_NOT_FOUND";
      throw error;
    }
  } else {
    patientId = `RCP-${crypto.randomUUID()}`;
  }
  const history = scopedRecords
    .filter(isCompletedAssessment)
    .filter((record) => recordPatientId(record) === patientId)
    .sort((first, second) => completionTimestamp(second) - completionTimestamp(first))
    .slice(0, 20)
    .map(historySummary);
  return {
    patient: { ...patient, patientId, phone: cleanPhone(patient?.phone) },
    patientHistory: { patientId, completedAssessments: history },
  };
}

export async function findReturningPatients({ query, limit = 10, hospitalId } = {}) {
  const scopedHospitalId = requireHospitalId(hospitalId);
  const normalizedQuery = normalizeText(query).slice(0, 100);
  if (normalizedQuery.length < 2) return [];
  const records = (await readDatabase())
    .filter((record) => assessmentBelongsToHospital(record, scopedHospitalId))
    .filter(isCompletedAssessment)
    .filter((record) => isValidPatientId(recordPatientId(record)));
  const groups = new Map();
  for (const record of records.sort((first, second) => completionTimestamp(second) - completionTimestamp(first))) {
    const snapshot = patientSnapshot(record);
    const haystack = [snapshot.patientId, snapshot.patientName, snapshot.phone].map(normalizeText);
    if (!haystack.some((value) => value.includes(normalizedQuery))) continue;
    if (!groups.has(snapshot.patientId)) groups.set(snapshot.patientId, { patient: snapshot, history: [] });
    if (groups.get(snapshot.patientId).history.length < 5) {
      groups.get(snapshot.patientId).history.push(historySummary(record));
    }
  }
  return [...groups.values()].slice(0, Math.min(20, Math.max(1, Math.floor(Number(limit) || 10))));
}

export async function saveCompletedDoctorReview(assessment) {
  if (!assessment?.assessmentId) throw new Error("Assessment ID is required before persistence.");
  const hospitalId = requireHospitalId(assessment.hospitalId);
  return queueMutation(async () => {
    const records = await readDatabase();
    const index = records.findIndex((record) => record.assessmentId === assessment.assessmentId);
    if (index < 0 || !assessmentBelongsToHospital(records[index], hospitalId)) return null;
    if (isCompletedAssessment(records[index])) {
      const error = new Error("Assessment already completed.");
      error.code = "ASSESSMENT_ALREADY_COMPLETED";
      throw error;
    }
    records[index] = assessment;
    await atomicWrite(records);
    return assessment;
  });
}

export function isCompletedAssessment(record) {
  return record?.workflowStatus === "completed" ||
    record?.doctorReview?.reviewStatus === "completed";
}

function completionTimestamp(record) {
  const value = record?.completedAt || record?.doctorReview?.reviewedAt || record?.createdAt || "";
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : 0;
}

export async function getCompletedAssessments({ limit = 100, search, hospitalId } = {}) {
  const scopedHospitalId = requireHospitalId(hospitalId);
  const normalizedSearch = normalizeText(search).slice(0, 100);
  const records = await readDatabase();
  return records
    .filter((record) => assessmentBelongsToHospital(record, scopedHospitalId))
    .filter(isCompletedAssessment)
    .filter((record) => !normalizedSearch || [
      record?.assessmentId,
      record?.patient?.patientName,
      record?.doctorReview?.disposition,
    ].some((value) => normalizeText(value).includes(normalizedSearch)))
    .sort((first, second) => completionTimestamp(second) - completionTimestamp(first))
    .slice(0, normalizeLimit(limit));
}

export async function getHospitalAssessmentAuditRecords({ hospitalId } = {}) {
  const scopedHospitalId = requireHospitalId(hospitalId);
  const records = await readDatabase();
  return records.filter((record) => assessmentBelongsToHospital(record, scopedHospitalId));
}
