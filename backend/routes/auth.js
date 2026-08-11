import express from "express";
import { authenticateStaff, authenticationConfigured, issueAccessToken, loginThrottle } from "../services/authService.js";
import { requireAuth } from "../middleware/authorization.js";

const router = express.Router();

router.post("/login", (req, res) => {
  if (!authenticationConfigured()) return res.status(503).json({ success: false, error: "Authentication is not configured." });
  const username = req.body?.username;
  const address = req.ip || req.socket?.remoteAddress || "unknown";
  const allowance = loginThrottle.check(username, address);
  if (!allowance.allowed) {
    res.set("Retry-After", String(Math.max(1, Math.ceil(allowance.retryAfterMs / 1000))));
    return res.status(429).json({ success: false, error: "Too many login attempts. Try again later." });
  }
  const user = authenticateStaff(username, req.body?.password);
  if (!user) {
    loginThrottle.failure(username, address);
    return res.status(401).json({ success: false, error: "Invalid username or password." });
  }
  loginThrottle.success(username, address);
  return res.json({ success: true, token: issueAccessToken(user), user });
});

router.get("/me", requireAuth, (req, res) => res.json({ success: true, user: req.auth }));
router.post("/logout", requireAuth, (_req, res) => res.json({ success: true }));

export default router;
