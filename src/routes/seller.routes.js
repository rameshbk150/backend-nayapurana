import express from "express";

import {
  getProfile,
  updateProfile,
  getDashboard,
} from "../controllers/seller.controller.js";

import { requireAuth } from "../middleware/auth.middleware.js";
import { authorize } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";

import {
  sellerProfileSchema,
} from "../seller.validation.js";

const router = express.Router();

router.use(requireAuth);
router.use(authorize("seller"));

router.get("/profile", getProfile);

router.put(
  "/profile",
  validate(sellerProfileSchema),
  updateProfile
);

router.get("/dashboard", getDashboard);

export default router;