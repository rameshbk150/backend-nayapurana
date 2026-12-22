import express from "express";

import {
  getProfile,
  updateProfile
} from "../controllers/user.controller.js";

import {
  requireAuth
} from "../middleware/auth.middleware.js";

import {
  validate
} from "../middleware/validate.middleware.js";

import {
  updateProfileSchema
} from "../validations/auth.validation.js";

const router = express.Router();

router.use((req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

router.get(
  "/profile",
  requireAuth,
  getProfile
);

router.put(
  "/profile",
  requireAuth,
  validate(updateProfileSchema),
  updateProfile
);

export default router;