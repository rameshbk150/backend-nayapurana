import env from "../../config/env.js";
import ApiError from "../../utils/ApiError.js";

const base = "https://apiv2.shiprocket.in/v1/external";
export const shiprocketConfigured = Boolean(env.SHIPROCKET_EMAIL && env.SHIPROCKET_PASSWORD);
let authorization;
let requestedAt;

export class ProviderError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function request(path, { data, token } = {}) {
  const response = await fetch(base + path, {
    method: data === undefined ? "GET" : "POST",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    headers: { Accept: "application/json", ...(data !== undefined && { "Content-Type": "application/json" }),
      ...(token && { Authorization: `Bearer ${token}` }) },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  if (!response.ok) throw new ProviderError(response.status, "Shiprocket rejected the request.");
  if (response.status === 204) return {};
  const text = await response.text();
  return text ? JSON.parse(text) : {};
}

async function token() {
  if (!shiprocketConfigured) throw new ApiError(503, "Shiprocket connection is not configured.");
  if (!authorization || Date.now() - requestedAt > 30 * 60_000) {
    requestedAt = Date.now();
    authorization = request("/auth/login", { data: { email: env.SHIPROCKET_EMAIL, password: env.SHIPROCKET_PASSWORD } })
      .then((response) => {
        if (typeof response.token !== "string" || !response.token) throw new ProviderError(401, "Shiprocket authentication failed.");
        return response.token;
      }).catch((error) => { authorization = null; throw error; });
  }
  return authorization;
}

async function send(path, data) {
  let credential;
  try { credential = await token(); }
  catch { throw new ProviderError(401, "Shiprocket authentication is unavailable."); }
  try { return await request(path, { data, token: credential }); }
  catch (error) {
    if (!(error instanceof ProviderError) || error.status !== 401) throw error;
    authorization = null;
    return request(path, { data, token: await token() });
  }
}

export function serviceability({ pickupPincode, deliveryPincode, weight }) {
  return send(`/courier/serviceability/?${new URLSearchParams({
    pickup_postcode: pickupPincode, delivery_postcode: deliveryPincode, cod: "1", weight: String(weight),
  })}`);
}

export async function createCarrierOrder(data) {
  const response = await send("/orders/create/adhoc", data);
  if (!Number.isSafeInteger(Number(response.order_id)) || Number(response.order_id) < 1 ||
      !Number.isSafeInteger(Number(response.shipment_id)) || Number(response.shipment_id) < 1) {
    throw new Error("Missing Shiprocket order confirmation.");
  }
  return { orderId: Number(response.order_id), shipmentId: Number(response.shipment_id) };
}

export async function assignWaybill(shipmentId, courierId) {
  const response = await send("/courier/assign/awb", { shipment_id: shipmentId, ...(courierId && { courier_id: courierId }) });
  const result = response.response?.data;
  if (!/^[A-Za-z0-9-]{1,100}$/.test(String(result?.awb_code ?? "")) || !result.courier_name) {
    throw new Error("Missing Shiprocket airway bill confirmation.");
  }
  return { trackingNumber: String(result.awb_code), carrier: String(result.courier_name).slice(0, 80) };
}

export async function requestPickup(shipmentId) {
  const response = await send("/courier/generate/pickup", { shipment_id: [shipmentId] });
  if (Number(response.pickup_status) !== 1) throw new Error("Pickup confirmation requires review.");
  return { scheduledAt: response.response?.pickup_scheduled_date ?? null };
}

export async function requestCancellation(orderId) {
  await send("/orders/cancel", { ids: [orderId] });
}

export const readCarrierTracking = (awb) => send(`/courier/track/awb/${encodeURIComponent(awb)}`);
