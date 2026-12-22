import express from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/auth.middleware.js";
import { authorize } from "../../middleware/role.middleware.js";
import { validate } from "../../middleware/validate.middleware.js";
import { maxCheckoutItems } from "../../order.validation.js";
import { parse, uuid } from "../../shared/operations.js";
import ApiError from "../../utils/ApiError.js";
import { createQuote, findAttempt, placeQuotedOrder } from "./checkout.service.js";

const router = express.Router();
const items = z.array(z.strictObject({
  product_id: z.number().int().min(1).max(4294967295),
  quantity: z.number().int().min(1).max(10000),
})).min(1).max(maxCheckoutItems).refine((lines) => new Set(lines.map(({ product_id }) => product_id)).size === lines.length,
  "Each product can only appear once in a checkout.");
const quoteSchema = z.discriminatedUnion("deliveryType", [
  z.strictObject({ deliveryType: z.literal("local_pickup"), items }),
  z.strictObject({ deliveryType: z.literal("home_delivery"), addressId: z.number().int().min(1).max(4294967295), items }),
]);

router.use(requireAuth, authorize("customer", "seller"));
router.use((req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
router.post("/quotes", validate(quoteSchema), async (req, res) => {
  res.status(201).json({ success: true, quote: await createQuote(req.user.id, req.validatedBody) });
});
router.post("/orders", validate(z.strictObject({ quoteId: uuid })), async (req, res) => {
  const key = parse(uuid, req.get("Idempotency-Key"), "A valid Idempotency-Key is required.");
  const { orderId, created } = await placeQuotedOrder(req.user.id, req.validatedBody.quoteId, key);
  res.status(created ? 201 : 200).json({ success: true, orderId });
});
router.get("/attempts/:key", async (req, res) => {
  const result = await findAttempt(req.user.id, parse(uuid, req.params.key));
  if (!result) throw new ApiError(404, "Checkout attempt not found.");
  res.json({ success: true, orderId: result.id });
});

export default router;
