import express from "express";
import { getCompletedAssessments } from "../services/auditService.js";

const router = express.Router();

function compactSummary(record) {
  return {
    assessmentId: record.assessmentId,
    patient: {
      patientName: record?.patient?.patientName || "Unknown Patient",
      age: record?.patient?.age ?? null,
      gender: record?.patient?.gender || "",
      language: record?.patient?.language || "",
    },
    originalPriority: record?.triageResult?.priority || null,
    finalPriority: record?.finalClinicalPriority || record?.doctorReview?.finalPriority || record?.triageResult?.priority || null,
    disposition: record?.doctorReview?.disposition || null,
    reviewedBy: record?.doctorReview?.doctorName || null,
    reviewedAt: record?.doctorReview?.reviewedAt || null,
    completedAt: record?.completedAt || record?.doctorReview?.reviewedAt || null,
    emergencyInterruption: record?.emergencyInterruption === true,
    emergencyHandoffStatus: record?.emergencyHandoff?.status || null,
    workflowStatus: "completed",
  };
}

router.get("/", async (req, res, next) => {
  try {
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit) ? Math.min(500, Math.max(1, Math.floor(rawLimit))) : 100;
    const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 100) : "";
    const assessments = await getCompletedAssessments({
      limit,
      search,
      hospitalId: req.auth.hospitalId,
    });
    return res.status(200).json({
      success: true,
      requestId: req.context?.requestId || null,
      count: assessments.length,
      filters: { limit, search: search || null },
      assessments: assessments.map(compactSummary),
    });
  } catch (error) {
    next(error);
  }
});

export default router;
