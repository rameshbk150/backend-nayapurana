import express from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/auth.middleware.js";
import { authorize } from "../../middleware/role.middleware.js";
import { requireSeller } from "../../middleware/seller.middleware.js";
import { validate } from "../../middleware/validate.middleware.js";
import { numericId, parse, uuid } from "../../shared/operations.js";
import { purchaseId } from "../orders/orders.routes.js";
import { getBuyerPurchase } from "../orders/orders.service.js";
import { acceptAssignment, bookShipment, collectCod, completeDelivery, getShipment,
  listAssignments, reportDeliveryException, shareLocation, startDelivery, startTracking, stopTracking } from "./delivery.service.js";

const noStore = (req, res, next) => { res.set("Cache-Control", "no-store"); next(); };
export const tracking = express.Router();
const buyerAccess = [requireAuth, authorize("customer", "seller"), noStore];
tracking.get("/orders/:orderId/tracking", buyerAccess, async (req, res) => {
  const purchase = await getBuyerPurchase(req.user.id, parse(purchaseId, req.params.orderId));
  const shipments = await Promise.all(purchase.orders.filter(({ shipment_id }) => shipment_id)
    .map(({ shipment_id }) => getShipment(shipment_id, req.user.id)));
  res.json({ success: true, shipments });
});
tracking.get("/shipments/:id/events", buyerAccess, async (req, res) => {
  const { events } = await getShipment(parse(numericId, req.params.id), req.user.id);
  res.json({ success: true, events });
});
tracking.get("/shipments/:id/location", buyerAccess, async (req, res) => {
  const { location } = await getShipment(parse(numericId, req.params.id), req.user.id);
  res.json({ success: true, location });
});

export const sellerShipping = express.Router();
sellerShipping.post("/:id/shipments", requireAuth, requireSeller, noStore, async (req, res) => {
  const shipmentId = await bookShipment(parse(numericId, req.params.id), req.seller.id);
  res.json({ success: true, shipmentId });
});

export const driver = express.Router();
driver.use(requireAuth, authorize("customer", "seller"), noStore);
driver.get("/assignments", async (req, res) => res.json({ success: true, assignments: await listAssignments(req.user.id) }));
driver.get("/assignments/:id", async (req, res) => {
  const [assignment] = await listAssignments(req.user.id, parse(numericId, req.params.id));
  res.json({ success: true, assignment });
});
driver.post("/assignments/:id/accept", async (req, res) => {
  await acceptAssignment(parse(numericId, req.params.id), req.user.id);
  res.json({ success: true });
});
driver.post("/assignments/:id/start", async (req, res) => {
  await startDelivery(parse(numericId, req.params.id), req.user.id);
  res.json({ success: true });
});
driver.post("/assignments/:id/exception", validate(z.strictObject({ reason: z.string().trim().min(3).max(500) })), async (req, res) => {
  await reportDeliveryException(parse(numericId, req.params.id), req.user.id, req.validatedBody.reason);
  res.json({ success: true });
});
driver.post("/assignments/:id/tracking", async (req, res) => {
  const sessionId = await startTracking(parse(numericId, req.params.id), req.user.id);
  res.status(201).json({ success: true, sessionId });
});
driver.delete("/assignments/:id/tracking/:sessionId", async (req, res) => {
  await stopTracking(parse(numericId, req.params.id), req.user.id, parse(uuid, req.params.sessionId));
  res.json({ success: true });
});
driver.post("/assignments/:id/location", validate(z.strictObject({
  sessionId: uuid, sequence: z.number().int().min(1).max(4294967295),
  latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(999999), capturedAt: z.iso.datetime(),
})), async (req, res) => {
  const accepted = await shareLocation(parse(numericId, req.params.id), req.user.id, req.validatedBody);
  res.json({ success: true, accepted });
});
driver.post("/assignments/:id/cod-collections", validate(z.strictObject({ amountPaise: z.string().regex(/^\d{1,12}$/) })), async (req, res) => {
  await collectCod(parse(numericId, req.params.id), req.user.id, req.validatedBody.amountPaise);
  res.json({ success: true });
});
driver.post("/assignments/:id/complete", validate(z.strictObject({
  recipientName: z.string().trim().min(2).max(100), note: z.string().trim().max(500).optional(),
})), async (req, res) => {
  await completeDelivery(parse(numericId, req.params.id), req.user.id, req.validatedBody);
  res.json({ success: true });
});
