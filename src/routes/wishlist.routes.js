import express from "express";
import { z } from "zod";

import {
  getAll,
  add,
  remove,
} from "../controllers/wishlist.controller.js";

import { requireAuth } from "../middleware/auth.middleware.js";
import { authorize } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";

const router = express.Router();

router.use(requireAuth);
router.use(authorize("customer", "seller"));

const wishlistSchema = z.object({
  product_id: z.number().int().positive(),
}).strict();

router.get("/", getAll);

router.post(
  "/",
  validate(wishlistSchema),
  add
);

router.delete("/:productId", remove);

export default router;