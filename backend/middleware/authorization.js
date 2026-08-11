import { verifyAccessToken } from "../services/authService.js";

function bearerToken(req) {
  const value = req.get?.("authorization") || req.headers?.authorization || "";
  return /^Bearer\s+/i.test(value) ? value.replace(/^Bearer\s+/i, "").trim() : "";
}

export function requireAuth(req, res, next) {
  const user = verifyAccessToken(bearerToken(req));
  if (!user) return res.status(401).json({ success: false, error: "Authentication required." });
  req.auth = user;
  return next();
}

export function requireRoles(...roles) {
  const allowed = new Set(roles);
  return (req, res, next) => {
    if (!req.auth) return res.status(401).json({ success: false, error: "Authentication required." });
    if (!allowed.has(req.auth.role)) return res.status(403).json({ success: false, error: "Access denied." });
    return next();
  };
}
