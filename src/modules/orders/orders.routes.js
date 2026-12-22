import express from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/auth.middleware.js";
import { authorize } from "../../middleware/role.middleware.js";
import { requireSeller } from "../../middleware/seller.middleware.js";
import { validate } from "../../middleware/validate.middleware.js";
import { numericId, pageCursor, parse, uuid } from "../../shared/operations.js";
import { changeSellerOrder, getBuyerPurchase, inspectSellerOrder, listBuyerPurchases, listSellerOrders } from "./orders.service.js";

export const purchaseId = z.union([numericId, uuid]);
const requiredReason = z.string().trim().min(3).max(500);
const noStore = (req, res, next) => { res.set("Cache-Control", "no-store"); next(); };

export const buyerOrders = express.Router();
buyerOrders.use(requireAuth, authorize("customer", "seller"), noStore);
buyerOrders.get("/", async (req, res) => res.json({ success: true, ...await listBuyerPurchases(req.user.id, pageCursor(req.query.before)) }));
buyerOrders.get("/:orderId", async (req, res) => {
  const order = await getBuyerPurchase(req.user.id, parse(purchaseId, req.params.orderId));
  res.json({ success: true, order });
});
buyerOrders.post("/:orderId/cancellation-requests", validate(z.strictObject({
  sellerOrderId: z.number().int().min(1).max(4294967295), reason: requiredReason,
})), async (req, res) => {
  const id = parse(purchaseId, req.params.orderId);
  const actor = { buyerId: req.user.id, ...(typeof id === "string" ? { purchaseId: id } : { legacy: id }) };
  await changeSellerOrder(req.validatedBody.sellerOrderId, actor, "cancel", req.validatedBody.reason);
  res.json({ success: true });
});

export const sellerOrders = express.Router();
sellerOrders.use(requireAuth, requireSeller, noStore);
sellerOrders.get("/", async (req, res) => res.json({ success: true, ...await listSellerOrders(req.seller.id, pageCursor(req.query.before)) }));
sellerOrders.get("/:id", async (req, res) => {
  const order = await inspectSellerOrder(parse(numericId, req.params.id), req.seller.id);
  res.json({ success: true, order });
});
sellerOrders.post("/:id/:action", async (req, res) => {
  const action = parse(z.enum(["confirm", "pack", "ready", "reject", "complete-pickup"]), req.params.action);
  const reason = action === "reject" ? parse(requiredReason, req.body?.reason) : null;
  await changeSellerOrder(parse(numericId, req.params.id), { sellerId: req.seller.id }, action, reason);
  res.json({ success: true });
});
