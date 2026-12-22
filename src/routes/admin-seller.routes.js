import express from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.middleware.js";
import { authorize } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import { getPendingVerifications, reviewSeller } from "../models/seller-verification.model.js";
import ApiError from "../utils/ApiError.js";

const router = express.Router();
const idSchema = z.string().regex(/^\d{1,10}$/).transform(Number).pipe(z.number().int().min(0).max(4294967295));
const reviewSchema = z.strictObject({
  status: z.enum(["verified", "rejected"]),
  revision: z.string().regex(/^[0-9a-f]{64}$/),
});

router.use(requireAuth, authorize("admin"));
router.use((req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

router.get("/", async (req, res) => {
  const after = idSchema.safeParse(req.query.after ?? "0");
  if (!after.success) throw new ApiError(400, "Invalid review cursor.");

  res.json({ success: true, ...await getPendingVerifications(after.data) });
});

router.patch("/:id/verification", validate(reviewSchema), async (req, res) => {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success || id.data === 0) throw new ApiError(400, "Invalid seller ID.");

  const { status, revision } = req.validatedBody;
  if (!(await reviewSeller(id.data, status, revision))) {
    throw new ApiError(409, "This seller profile changed or was already reviewed. Refresh the review list.");
  }

  res.json({ success: true, status });
});

export default router;
