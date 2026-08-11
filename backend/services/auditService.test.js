import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { assessmentBelongsToHospital, getAssessmentById, saveAssessment } from "./auditService.js";

test("assessment ownership is hospital-scoped and fail-closed", () => {
  const record = { assessmentId: "one", hospitalId: "hospital-a" };
  assert.equal(assessmentBelongsToHospital(record, "hospital-a"), true);
  assert.equal(assessmentBelongsToHospital(record, "hospital-b"), false);
  assert.equal(assessmentBelongsToHospital(record, ""), false);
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
