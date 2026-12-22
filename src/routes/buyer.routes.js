import express from "express";
import { z } from "zod";

import {
  getProfile,
  updateProfile,
  getDashboard,
} from "../controllers/buyer.controller.js";

import { createOrder, listOrders } from "../controllers/order.controller.js";
import { checkoutSchema } from "../order.validation.js";

import { requireAuth } from "../middleware/auth.middleware.js";
import { authorize } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";

const router = express.Router();

const buyerSchema = z.object({
  preferred_location: z.string().trim().max(150),
}).strict();

router.use(requireAuth);
router.use(authorize("customer", "seller"));

router.get("/profile", getProfile);

router.put(
  "/profile",
  validate(buyerSchema),
  updateProfile
);

router.get("/dashboard", getDashboard);
router.get("/orders", listOrders);
router.post("/orders", validate(checkoutSchema), createOrder);

export default router;