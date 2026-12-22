import { createHash, timingSafeEqual } from "node:crypto";
import express from "express";
import rateLimit from "express-rate-limit";
import env from "../../config/env.js";
import pool from "../../config/db.js";
import ApiError from "../../utils/ApiError.js";
import { transaction } from "../../shared/operations.js";
import { applyCarrierUpdate } from "./delivery.service.js";

function carrierStatus(value) {
  switch (String(value).trim().toLowerCase().replace(/[_-]+/g, " ")) {
    case "picked up": case "pickup completed": return "picked_up";
    case "shipped": case "in transit": case "reached at destination hub": return "in_transit";
    case "out for delivery": return "out_for_delivery";
    case "delivered": return "delivered";
    case "canceled": case "cancelled": case "cancelled before dispatched": return "cancelled";
    case "undelivered": case "delayed": case "lost": case "damaged": case "rto initiated": case "pickup exception": return "exception";
    default: return null;
  }
}

function carrierDate(value) {
  if (typeof value !== "string") return null;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const dateTime = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})?$/.test(value);
  if (!dateOnly && !dateTime) return null;
  const time = dateOnly ? value + "T00:00:00+05:30" : value.replace(" ", "T");
  const date = new Date(/(?:Z|[+-]\d{2}:\d{2})$/.test(time) ? time : time + "+05:30");
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function normalizeCarrierUpdate(body) {
  const trackingNumber = String(body?.awb ?? body?.awb_code ?? "").trim();
  if (!/^[A-Za-z0-9-]{1,100}$/.test(trackingNumber)) throw new ApiError(400, "A valid shipment tracking number is required.");
  const scans = Array.isArray(body.scans) ? body.scans : [];
  const scan = scans.reduce((latest, current) => (carrierDate(current?.date) ?? "") > (carrierDate(latest?.date) ?? "") ? current : latest, null);
  const text = String(body.current_status ?? body.shipment_status ?? "");
  const occurredAt = carrierDate(body.current_timestamp) ?? carrierDate(scan?.date);
  const status = carrierStatus(text);
  return {
    trackingNumber, status, occurredAt, eta: carrierDate(body.etd),
    description: text.slice(0, 500) || null,
    locality: typeof scan?.location === "string" ? scan.location.slice(0, 200) : null,
  };
}

export async function enqueueCarrierUpdate(event) {
  const key = createHash("sha256").update(JSON.stringify(event)).digest("hex");
  await pool.execute(`INSERT INTO carrier_webhook_receipts (event_key, event, received_at) VALUES (?, ?, UTC_TIMESTAMP())
    ON DUPLICATE KEY UPDATE event_key = carrier_webhook_receipts.event_key`, [key, JSON.stringify(event)]);
}

export async function processCarrierReceipts() {
  // Process each receipt in its own transaction to avoid locking multiple shipments together.
  const [rows] = await pool.execute(`SELECT event_key FROM carrier_webhook_receipts r WHERE processed_at IS NULL
    AND (outcome IS NULL OR EXISTS (SELECT 1 FROM shipments s WHERE s.provider = 'shiprocket'
      AND s.tracking_number = JSON_UNQUOTE(JSON_EXTRACT(r.event, '$.trackingNumber')))) ORDER BY received_at LIMIT 20`);
  for (const { event_key } of rows) {
    await transaction(async (connection) => {
      const [[row]] = await connection.execute(`SELECT event FROM carrier_webhook_receipts WHERE event_key = ?
        AND processed_at IS NULL FOR UPDATE SKIP LOCKED`, [event_key]);
      if (!row) return;
      const event = row.event;
      const outcome = event.status && event.occurredAt ? await applyCarrierUpdate(connection, event) : "unsupported";
      await connection.execute("UPDATE carrier_webhook_receipts SET processed_at = IF(? = 'unlinked', NULL, UTC_TIMESTAMP()), outcome = ? WHERE event_key = ?",
        [outcome, outcome, event_key]);
    });
  }
}

const router = express.Router();
router.post("/carrier-updates", rateLimit({ windowMs: 60_000, limit: 1000, standardHeaders: true, legacyHeaders: false }), async (req, res) => {
  const expected = Buffer.from(env.CARRIER_WEBHOOK_TOKEN);
  const received = Buffer.from(req.get("x-api-key") ?? "");
  if (!expected.length || received.length !== expected.length || !timingSafeEqual(received, expected)) {
    throw new ApiError(401, "Invalid carrier credentials.");
  }
  await enqueueCarrierUpdate(normalizeCarrierUpdate(req.body));
  res.json({ success: true });
});

export default router;
