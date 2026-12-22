import { isTrustedFrontendOrigin } from "../config/frontend-origin.js";

export const csrfProtection = (req, res, next) => {
  const safeMethods = ["GET", "HEAD", "OPTIONS"];

  if (safeMethods.includes(req.method)) {
    return next();
  }

  const origin = req.get("Origin");

  if (!isTrustedFrontendOrigin(origin)) {
    return res.status(403).json({
      success: false,
      message: "Untrusted request origin.",
    });
  }

  next();
};
