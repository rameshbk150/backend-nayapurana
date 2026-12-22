import express from "express";

import {
  register,
  login,
  refresh,
  getMe,
  logout,
  logoutAll,
  requestEmailVerification,
  verifyEmail,
} from "../controllers/auth.controller.js";

import {
  registerSchema,
  loginSchema,
  emailVerificationSchema,
} from "../validations/auth.validation.js";

import { validate } from "../middleware/validate.middleware.js";
import { requireAuth } from "../middleware/auth.middleware.js";

import {
  loginLimiter,
  registerLimiter,
  refreshLimiter,
  emailVerificationLimiter,
} from "../middleware/rateLimit.middleware.js";

const router = express.Router();

router.use((req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

// Public routes
router.post(
  "/register",
  registerLimiter,
  validate(registerSchema),
  register
);

router.get("/login", (req, res) => {
  return res.set("Allow", "POST").status(405).json({
    success: false,
    message: "Use POST to sign in.",
  });
});

router.post(
  "/login",
  loginLimiter,
  validate(loginSchema),
  login
);

router.post(
  "/refresh",
  refreshLimiter,
  refresh
);

router.post("/logout", logout);

router.post(
  "/email-verification/confirm",
  validate(emailVerificationSchema),
  verifyEmail
);

// Protected routes
router.post(
  "/email-verification/send",
  requireAuth,
  emailVerificationLimiter,
  requestEmailVerification
);

router.get(
  "/me",
  requireAuth,
  getMe
);

router.post(
  "/logout-all",
  requireAuth,
  logoutAll
);

export default router;
