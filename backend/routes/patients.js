import express from "express";
import { findReturningPatients } from "../services/auditService.js";

const router = express.Router();

router.get("/lookup", async (req, res, next) => {
  try {
    const query = typeof req.query.query === "string" ? req.query.query.trim().slice(0, 100) : "";
    const limit = Math.min(20, Math.max(1, Math.floor(Number(req.query.limit) || 10)));
    const patients = await findReturningPatients({ query, limit, hospitalId: req.auth.hospitalId });
    return res.status(200).json({
      success: true,
      requestId: req.context?.requestId || null,
      count: patients.length,
      patients,
    });
  } catch (error) {
    next(error);
  }
});

export default router;
