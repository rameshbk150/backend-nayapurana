import pool from "../../config/db.js";
import ApiError from "../../utils/ApiError.js";
import { notify, transaction } from "../../shared/operations.js";
import { formatAmount, toPaise } from "../../shared/money.js";
import { lockShipment } from "./delivery.service.js";
import { enqueueCarrierUpdate, normalizeCarrierUpdate } from "./carrier-webhook.js";
import { assignWaybill, createCarrierOrder, ProviderError, readCarrierTracking, requestCancellation, requestPickup,
  serviceability, shiprocketConfigured } from "./shiprocket.provider.js";

const providerShipment = (shipment) => /^[1-9]\d{0,13}$/.test(shipment.provider_shipment_id ?? "") ? Number(shipment.provider_shipment_id) : null;

export async function carrierRates(id, input) {
  if (!shiprocketConfigured) throw new ApiError(503, "Shiprocket connection is not configured.");
  const [[row]] = await pool.execute("SELECT o.delivery_address FROM shipments s JOIN orders o ON o.id = s.order_id WHERE s.id = ?", [id]);
  if (!row?.delivery_address) throw new ApiError(404, "The shipment has no delivery address.");
  let response;
  try { response = await serviceability({ ...input, deliveryPincode: row.delivery_address.pincode }); }
  catch (error) {
    if (error.status === 404) return [];
    throw new ApiError(502, "Shiprocket rates are temporarily unavailable.");
  }
  return (response.data?.available_courier_companies ?? []).slice(0, 30).map((item) => ({
    id: item.courier_company_id, name: item.courier_name, rate: item.rate, eta: item.etd,
  }));
}

export async function listCarrierJobs(id) {
  const [jobs] = await pool.execute("SELECT kind, state, updated_at FROM carrier_jobs WHERE shipment_id = ? ORDER BY id", [id]);
  return { configured: shiprocketConfigured, jobs };
}

export async function queueCarrierJob(id, kind, input, audit) {
  if (!shiprocketConfigured) throw new ApiError(503, "Shiprocket connection is not configured.");
  return transaction(async (connection) => {
    const { shipment, order } = await lockShipment(connection, id);
    if (shipment.status !== "booked" || order.payment_status !== "pending") {
      throw new ApiError(409, "Carrier actions require a booked, unshipped order with a pending payment.");
    }
    const [jobs] = await connection.execute("SELECT kind, state, result FROM carrier_jobs WHERE shipment_id = ? FOR UPDATE", [id]);
    const existing = jobs.find((job) => job.kind === kind);
    if (["queued", "running", "done"].includes(existing?.state)) return;
    if (existing?.state === "review" || jobs.some((job) => job.state === "review" || ["queued", "running"].includes(job.state))) {
      throw new ApiError(409, "Resolve the existing carrier action before starting another.");
    }
    if (kind === "book") {
      if (shipment.tracking_number) throw new ApiError(409, "The shipment already has a carrier booking.");
      const [[driver]] = await connection.execute("SELECT id FROM delivery_assignments WHERE active_shipment_id = ?", [id]);
      if (driver) throw new ApiError(409, "Revoke the manual driver assignment before booking a carrier.");
      const phone = order.delivery_address?.phone?.replace(/^\+91(?=\d{10}$)/, "");
      if (!/^[6-9]\d{9}$/.test(phone ?? "")) throw new ApiError(400, "Carrier booking requires a valid Indian recipient mobile number.");
      await connection.execute("UPDATE shipments SET provider = 'shiprocket' WHERE id = ?", [id]);
    } else if (shipment.provider !== "shiprocket" || !shipment.tracking_number || !providerShipment(shipment)) {
      throw new ApiError(409, "Link a carrier shipment and AWB first.");
    }
    if (kind === "cancel") {
      input.providerOrderId ??= jobs.find((job) => job.kind === "book")?.result?.orderId;
      if (!input.providerOrderId) throw new ApiError(400, "Enter the external Shiprocket order ID for this booking.");
    }
    await connection.execute(`INSERT INTO carrier_jobs (shipment_id, kind, input) VALUES (?, ?, ?) AS incoming
      ON DUPLICATE KEY UPDATE input = incoming.input, state = 'queued', available_at = UTC_TIMESTAMP(), attempts = 0`,
    [id, kind, JSON.stringify(input)]);
    await audit(connection);
  });
}

async function claimCarrierJob() {
  return transaction(async (connection) => {
    const [[job]] = await connection.execute(`SELECT id, shipment_id, kind, input, result, attempts FROM carrier_jobs
      WHERE state = 'queued' AND available_at <= UTC_TIMESTAMP() ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED`);
    if (job) await connection.execute("UPDATE carrier_jobs SET state = 'running', attempts = attempts + 1, started_at = UTC_TIMESTAMP() WHERE id = ?", [job.id]);
    return job;
  });
}

async function carrierPayload(shipmentId, input) {
  const [[order]] = await pool.execute(`SELECT o.id, o.order_number, o.total_amount, o.delivery_address, u.email,
    CAST(l.shipping_paise AS CHAR) AS shipping FROM shipments s JOIN orders o ON o.id = s.order_id
    JOIN users u ON u.id = o.buyer_id JOIN buyer_order_sellers l ON l.order_id = o.id WHERE s.id = ?`, [shipmentId]);
  const [items] = await pool.execute("SELECT product_id, product_name, quantity, unit_price FROM order_items WHERE order_id = ? ORDER BY id", [order.id]);
  const { full_name, address_line, landmark, city, state, pincode, phone } = order.delivery_address;
  const [first, ...last] = full_name.trim().split(/\s+/);
  const placedAt = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "short" }).format(new Date());
  return {
    order_id: order.order_number, order_date: placedAt, pickup_location: input.pickupLocation,
    billing_customer_name: first, billing_last_name: last.join(" "), billing_address: address_line, billing_address_2: landmark || "",
    billing_city: city, billing_state: state, billing_pincode: Number(pincode), billing_country: "India",
    billing_email: order.email, billing_phone: Number(phone.replace(/^\+91(?=\d{10}$)/, "")), shipping_is_billing: true,
    order_items: items.map((item) => ({ name: item.product_name, sku: String(item.product_id), units: item.quantity, selling_price: item.unit_price })),
    payment_method: "COD", sub_total: formatAmount(toPaise(order.total_amount) - BigInt(order.shipping)),
    shipping_charges: formatAmount(BigInt(order.shipping)), length: input.length, breadth: input.breadth, height: input.height, weight: input.weight,
  };
}

async function executeCarrierJob(job) {
  const [[shipment]] = await pool.execute("SELECT * FROM shipments WHERE id = ?", [job.shipment_id]);
  if (shipment.status !== "booked") throw new ProviderError(400, "Shipment state changed.");
  if (job.kind === "book") {
    const external = job.result ?? await createCarrierOrder(await carrierPayload(job.shipment_id, job.input));
    if (!job.result) await pool.execute("UPDATE carrier_jobs SET result = ? WHERE id = ?", [JSON.stringify(external), job.id]);
    const assigned = await assignWaybill(external.shipmentId, job.input.courierId);
    await transaction(async (connection) => {
      const { order } = await lockShipment(connection, job.shipment_id);
      await connection.execute("UPDATE shipments SET carrier = ?, tracking_number = ?, provider_shipment_id = ? WHERE id = ?",
        [assigned.carrier, assigned.trackingNumber, String(external.shipmentId), job.shipment_id]);
      await connection.execute("UPDATE carrier_jobs SET state = 'done' WHERE id = ?", [job.id]);
      await notify(connection, order.buyer_id, "shipment.updated", job.shipment_id);
    });
    return;
  }
  const result = job.kind === "pickup" ? await requestPickup(providerShipment(shipment)) : await requestCancellation(job.input.providerOrderId);
  await pool.execute("UPDATE carrier_jobs SET state = 'done', result = ? WHERE id = ?", [result ? JSON.stringify(result) : null, job.id]);
}

export async function processCarrierJobs() {
  if (!shiprocketConfigured) return;
  await pool.execute(`UPDATE carrier_jobs SET state = 'review' WHERE state = 'running' AND started_at < UTC_TIMESTAMP() - INTERVAL 2 MINUTE`);
  const job = await claimCarrierJob();
  if (!job) return;
  try { await executeCarrierJob(job); }
  catch (error) {
    if (error instanceof ProviderError && error.status === 429 && job.attempts < 3) {
      await pool.execute("UPDATE carrier_jobs SET state = 'queued', available_at = UTC_TIMESTAMP() + INTERVAL 1 MINUTE WHERE id = ?", [job.id]);
      return;
    }
    const denied = error instanceof ProviderError && [400, 401, 403, 404, 429].includes(error.status);
    // An uncertain write may have reached the carrier. Require reconciliation before another request.
    await pool.execute("UPDATE carrier_jobs SET state = ? WHERE id = ?", [denied ? "failed" : "review", job.id]);
  }
}

const statusLabels = { 6: "shipped", 7: "delivered", 8: "cancelled", 9: "rto initiated", 12: "lost",
  17: "out for delivery", 18: "in transit", 20: "pickup exception", 21: "undelivered", 22: "delayed", 25: "damaged", 42: "picked up", 45: "cancelled" };
let checkedThrough = 0;

export async function reconcileCarrierShipments() {
  if (!shiprocketConfigured) return;
  const [rows] = await pool.execute(`SELECT id, tracking_number FROM shipments WHERE id > ? AND provider = 'shiprocket'
    AND tracking_number IS NOT NULL AND status NOT IN ('cancelled','delivered') ORDER BY id LIMIT 10`, [checkedThrough]);
  checkedThrough = rows.length < 10 ? 0 : rows.at(-1).id;
  for (const { tracking_number } of rows) {
    try {
      const { tracking_data: tracking } = await readCarrierTracking(tracking_number);
      const latest = tracking?.shipment_track?.[0];
      const scan = tracking?.shipment_track_activities?.[0];
      const status = statusLabels[tracking?.shipment_status] ?? latest?.current_status;
      const result = normalizeCarrierUpdate({ awb: tracking_number, current_status: status,
        current_timestamp: latest?.delivered_date || scan?.date, scans: scan ? [scan] : [], etd: tracking?.etd });
      if (result.status && result.occurredAt) await enqueueCarrierUpdate(result);
    } catch (error) {
      if (error instanceof ProviderError && [401, 403, 429].includes(error.status)) return;
    }
  }
}
