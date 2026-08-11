import express from "express";
import {
  createHospitalStaff,
  getHospitalProfile,
  listHospitalStaff,
  setHospitalStaffActive,
  updateHospitalProfile,
} from "../services/authService.js";
import { getHospitalAuditLog } from "../services/adminAuditService.js";

const router = express.Router();

router.get("/staff", (req, res, next) => {
  try { return res.json({ success: true, staff: listHospitalStaff(req.auth) }); } catch (error) { return next(error); }
});

router.post("/staff", (req, res, next) => {
  try { return res.status(201).json({ success: true, staff: createHospitalStaff(req.auth, req.body) }); } catch (error) { return next(error); }
});

router.patch("/staff/:staffId/status", (req, res, next) => {
  try { return res.json({ success: true, staff: setHospitalStaffActive(req.auth, req.params.staffId, req.body?.active) }); } catch (error) { return next(error); }
});

router.get("/hospital", (req, res, next) => {
  try { return res.json({ success: true, hospital: getHospitalProfile(req.auth) }); } catch (error) { return next(error); }
});

router.patch("/hospital", (req, res, next) => {
  try { return res.json({ success: true, hospital: updateHospitalProfile(req.auth, req.body) }); } catch (error) { return next(error); }
});

router.get("/audit-log", async (req, res, next) => {
  try {
    const result = await getHospitalAuditLog(req.auth, req.query);
    return res.json({ success: true, ...result });
  } catch (error) { return next(error); }
});

export default router;
