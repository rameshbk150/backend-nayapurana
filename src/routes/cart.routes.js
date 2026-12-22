import express from "express";
import { z } from "zod";
import { getCartItems, syncCartItems } from "../controllers/cart.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { authorize } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";

const router = express.Router();
router.use(requireAuth);
router.use(authorize("customer", "seller"));

const cartSchema = z.object({
  items: z.array(z.object({
    product_id: z.number().int().min(1).max(4294967295),
    quantity: z.number().int().min(0).max(10000),
  }).strict()).max(20).refine(
    (items) => new Set(items.map((item) => item.product_id)).size === items.length,
    { message: "Each product can only appear once in a cart." }
  ),
}).strict();

router.get("/", getCartItems);
router.put("/", validate(cartSchema), syncCartItems);
router.patch("/", validate(cartSchema.extend({ merge: z.boolean().optional() })), syncCartItems);

export default router;
