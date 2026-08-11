import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { assessmentBelongsToHospital, getAssessmentById, getCompletedAssessments, isCompletedAssessment, saveAssessment, saveCompletedDoctorReview } from "./auditService.js";

test("assessment ownership is hospital-scoped and fail-closed", () => {
  const record = { assessmentId: "one", hospitalId: "hospital-a" };
  assert.equal(assessmentBelongsToHospital(record, "hospital-a"), true);
  assert.equal(assessmentBelongsToHospital(record, "hospital-b"), false);
  assert.equal(assessmentBelongsToHospital(record, ""), false);
});

test("completed assessments recognize legacy markers, exclude active records, search plainly, and sort newest first", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "ruralcare-completed-"));
  const file = path.join(directory, "assessments.json");
  const previous = process.env.RURALCARE_ASSESSMENT_DATA_FILE;
  process.env.RURALCARE_ASSESSMENT_DATA_FILE = file;
  try {
    await saveAssessment({ assessmentId: "active", hospitalId: "hospital-a", patient: { patientName: "Active" } });
    await saveAssessment({ assessmentId: "older", hospitalId: "hospital-a", workflowStatus: "completed", completedAt: "2026-01-01T00:00:00.000Z", patient: { patientName: "Alpha [literal]" } });
    await saveAssessment({ assessmentId: "newer", hospitalId: "hospital-a", doctorReview: { reviewStatus: "completed", reviewedAt: "2026-02-01T00:00:00.000Z", disposition: "Referral" }, patient: { patientName: "Beta" } });
    await saveAssessment({ assessmentId: "other", hospitalId: "hospital-b", workflowStatus: "completed", completedAt: "2026-03-01T00:00:00.000Z" });
    assert.equal(isCompletedAssessment({ doctorReview: { reviewStatus: "completed" } }), true);
    assert.deepEqual((await getCompletedAssessments({ hospitalId: "hospital-a" })).map(({ assessmentId }) => assessmentId), ["newer", "older"]);
    assert.deepEqual((await getCompletedAssessments({ hospitalId: "hospital-a", search: "[literal]" })).map(({ assessmentId }) => assessmentId), ["older"]);
    assert.equal((await getCompletedAssessments({ hospitalId: "hospital-a", limit: 1 })).length, 1);
  } finally {
    if (previous === undefined) delete process.env.RURALCARE_ASSESSMENT_DATA_FILE;
    else process.env.RURALCARE_ASSESSMENT_DATA_FILE = previous;
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("doctor review completion is atomic and cannot be overwritten concurrently", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "ruralcare-review-lock-"));
  const file = path.join(directory, "assessments.json");
  const previous = process.env.RURALCARE_ASSESSMENT_DATA_FILE;
  process.env.RURALCARE_ASSESSMENT_DATA_FILE = file;
  try {
    const base = { assessmentId: "review", hospitalId: "hospital-a", marker: "preserved" };
    await saveAssessment(base);
    const outcomes = await Promise.allSettled([
      saveCompletedDoctorReview({ ...base, workflowStatus: "completed", completedAt: "first", finalClinicalPriority: "Low", doctorReview: { reviewStatus: "completed", disposition: "Home Care" } }),
      saveCompletedDoctorReview({ ...base, workflowStatus: "completed", completedAt: "second", finalClinicalPriority: "Critical", doctorReview: { reviewStatus: "completed", disposition: "Emergency Transfer" } }),
    ]);
    assert.equal(outcomes.filter(({ status }) => status === "fulfilled").length, 1);
    assert.equal(outcomes.filter(({ status }) => status === "rejected").length, 1);
    const stored = await getAssessmentById("review", { hospitalId: "hospital-a" });
    assert.equal(stored.marker, "preserved");
    assert.equal(["first", "second"].includes(stored.completedAt), true);
  } finally {
    if (previous === undefined) delete process.env.RURALCARE_ASSESSMENT_DATA_FILE;
    else process.env.RURALCARE_ASSESSMENT_DATA_FILE = previous;
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("legacy assessments are visible only to the configured development legacy hospital", () => {
  assert.equal(assessmentBelongsToHospital({ assessmentId: "legacy" }, "demo-hospital"), true);
  assert.equal(assessmentBelongsToHospital({ assessmentId: "legacy" }, "hospital-b"), false);
});

test("injected persistence enforces ownership without accessing the application data file", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "ruralcare-audit-"));
  const file = path.join(directory, "isolated.json");
  const previous = process.env.RURALCARE_ASSESSMENT_DATA_FILE;
  process.env.RURALCARE_ASSESSMENT_DATA_FILE = file;
  try {
    await saveAssessment({ assessmentId: "owned", hospitalId: "hospital-a", marker: "preserved" });
    assert.equal((await getAssessmentById("owned", { hospitalId: "hospital-a" })).marker, "preserved");
    assert.equal(await getAssessmentById("owned", { hospitalId: "hospital-b" }), null);
    await assert.rejects(() => saveAssessment({ assessmentId: "owned", hospitalId: "hospital-b" }), /ownership conflict/i);
  } finally {
    if (previous === undefined) delete process.env.RURALCARE_ASSESSMENT_DATA_FILE;
    else process.env.RURALCARE_ASSESSMENT_DATA_FILE = previous;
    await fs.rm(directory, { recursive: true, force: true });
  }
});
