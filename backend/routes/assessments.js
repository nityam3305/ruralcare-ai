import express from "express";

import {
  getAssessmentById,
  getAssessments,
} from "../services/auditService.js";

const router = express.Router();

/*
  GET /api/assessments

  Optional query parameters:

  ?limit=50
  ?priority=Critical
  ?search=patientNameOrAssessmentId
*/
router.get("/", async (req, res, next) => {
  try {
    const rawLimit = Number(req.query.limit);

    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0
        ? Math.min(rawLimit, 500)
        : 100;

    const priority =
      typeof req.query.priority === "string"
        ? req.query.priority.trim()
        : "";

    const search =
      typeof req.query.search === "string"
        ? req.query.search.trim()
        : "";

    const assessments = await getAssessments({
      limit,
      priority: priority || undefined,
      search: search || undefined,
      hospitalId: req.auth.hospitalId,
    });

    return res.status(200).json({
      success: true,
      requestId: req.context?.requestId || null,
      count: assessments.length,
      filters: {
        limit,
        priority: priority || null,
        search: search || null,
      },
      assessments,
    });
  } catch (error) {
    next(error);
  }
});

/*
  GET /api/assessments/:id
*/
router.get("/:id", async (req, res, next) => {
  try {
    const assessmentId = String(req.params.id || "").trim();

    if (!assessmentId) {
      return res.status(400).json({
        success: false,
        requestId: req.context?.requestId || null,
        error: "Assessment ID is required.",
      });
    }

    const assessment = await getAssessmentById(
      assessmentId,
      { hospitalId: req.auth.hospitalId }
    );

    if (!assessment) {
      return res.status(404).json({
        success: false,
        requestId: req.context?.requestId || null,
        error: "Assessment not found.",
      });
    }

    return res.status(200).json({
      success: true,
      requestId: req.context?.requestId || null,
      assessment,
    });
  } catch (error) {
    next(error);
  }
});

export default router;
