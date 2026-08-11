import fs from "fs/promises";
import path from "path";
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
