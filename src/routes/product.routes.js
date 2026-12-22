import express from "express";

import {
  getAll,
  getCheckoutQuote,
  getOne,
  getMine,
  create,
  update,
  publish,
  remove,
} from "../controllers/product.controller.js";

import { requireAuth } from "../middleware/auth.middleware.js";
import { requireSeller, requireVerifiedSeller } from "../middleware/seller.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import { readProductUpload } from "../middleware/product-upload.middleware.js";
import { createProductSchema, productSchema } from "../product.validation.js";

const router = express.Router();

router.get("/", getAll);

router.get(
  "/mine",
  requireAuth,
  requireSeller,
  getMine
);

router.post(
  "/",
  requireAuth,
  requireSeller,
  readProductUpload,
  validate(createProductSchema),
  create
);

router.put(
  "/:id",
  requireAuth,
  requireSeller,
  readProductUpload,
  validate(productSchema),
  update
);

router.patch(
  "/:id/publish",
  requireAuth,
  requireSeller,
  requireVerifiedSeller,
  publish
);

router.delete(
  "/:id",
  requireAuth,
  requireSeller,
  remove
);

router.get("/checkout", getCheckoutQuote);
router.get("/:id", getOne);

export default router;
