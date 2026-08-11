import express from "express";

import {
  getAssessmentStatistics,
} from "../services/auditService.js";

const router = express.Router();

/*
  GET /api/statistics
*/
router.get("/", async (req, res, next) => {
  try {
    const statistics =
      await getAssessmentStatistics({ hospitalId: req.auth.hospitalId });

    return res.status(200).json({
      success: true,

      requestId:
        req.context?.requestId || null,

      statistics,

      generatedAt:
        new Date().toISOString(),
    });
  } catch (error) {
    next(error);
  }
});

export default router;
