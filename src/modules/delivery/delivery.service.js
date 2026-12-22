import { randomUUID } from "node:crypto";
import pool from "../../config/db.js";
import { toPaise } from "../../shared/money.js";
import { notify, transaction } from "../../shared/operations.js";
import ApiError from "../../utils/ApiError.js";
import { cancelSellerOrder, lockOrder, recordOrderChange } from "../orders/orders.service.js";

const shipmentFields = `s.id, s.order_id, s.provider, s.status, s.carrier, s.tracking_number, s.eta,
  CAST(o.total_amount * 100 AS DECIMAL(20,0)) AS amountPaise, o.payment_status, o.order_number`;
const shipmentJoin = "FROM shipments s JOIN orders o ON o.id = s.order_id";

export async function lockShipment(connection, id) {
  const [[ref]] = await connection.execute("SELECT order_id FROM shipments WHERE id = ?", [id]);
  if (!ref) throw new ApiError(404, "Shipment not found.");
  const order = await lockOrder(connection, ref.order_id);
  const [[shipment]] = await connection.execute("SELECT * FROM shipments WHERE id = ? FOR UPDATE", [id]);
  return { shipment, order };
}

async function shipmentEvent(connection, shipment, order, status, { description = null, locality = null, occurredAt = new Date() } = {}) {
  await connection.execute("UPDATE shipments SET status = ? WHERE id = ?", [status, shipment.id]);
  await connection.execute(`INSERT INTO shipment_events (shipment_id, status, description, locality, occurred_at)
    VALUES (?, ?, ?, ?, ?)`, [shipment.id, status, description, locality, occurredAt]);
  await notify(connection, order.buyer_id, "shipment.updated", shipment.id);
}

async function orderShipped(connection, order) {
  if (order.order_status !== "processing") return;
  await connection.execute("UPDATE orders SET order_status = 'shipped' WHERE id = ?", [order.id]);
  await recordOrderChange(connection, order, "shipped");
}

async function orderDelivered(connection, order) {
  await connection.execute("UPDATE orders SET order_status = 'completed' WHERE id = ?", [order.id]);
  await recordOrderChange(connection, order, "completed");
}

async function stopAssignmentTracking(connection, assignmentId) {
  await connection.execute(`DELETE l FROM delivery_location_latest l JOIN tracking_sessions t ON t.id = l.session_id
    WHERE t.assignment_id = ?`, [assignmentId]);
  await connection.execute("UPDATE tracking_sessions SET stopped_at = UTC_TIMESTAMP() WHERE assignment_id = ? AND stopped_at IS NULL",
    [assignmentId]);
}

export async function getLocation(shipmentId, buyerId = null) {
  const [[row]] = await pool.execute(`SELECT l.latitude, l.longitude, l.accuracy_m, l.captured_at, l.received_at
    ${shipmentJoin}
    JOIN delivery_assignments a ON a.active_shipment_id = s.id AND a.status = 'accepted'
    JOIN tracking_sessions t ON t.active_assignment_id = a.id
    JOIN delivery_location_latest l ON l.session_id = t.id
    WHERE s.id = ? AND s.status = 'out_for_delivery' AND (? IS NULL OR o.buyer_id = ?)`, [shipmentId, buyerId, buyerId]);
  return row ?? null;
}

export async function getShipment(shipmentId, buyerId = null) {
  const [[shipment]] = await pool.execute(`SELECT ${shipmentFields} ${shipmentJoin}
    WHERE s.id = ? AND (? IS NULL OR o.buyer_id = ?)`, [shipmentId, buyerId, buyerId]);
  if (!shipment) throw new ApiError(404, "Shipment not found.");
  const [events] = await pool.execute(`SELECT status, description, locality, occurred_at FROM shipment_events
    WHERE shipment_id = ? ORDER BY occurred_at DESC, id DESC LIMIT 100`, [shipmentId]);
  let assignment;
  if (buyerId === null) {
    [[assignment]] = await pool.execute(`SELECT a.id, a.driver_id, a.status, u.name AS driver_name
      FROM delivery_assignments a JOIN users u ON u.id = a.driver_id WHERE a.active_shipment_id = ?`, [shipmentId]);
  }
  return { ...shipment, events, location: await getLocation(shipmentId, buyerId), ...(buyerId === null && { assignment: assignment ?? null }) };
}

export async function listShipments(before, status) {
  const [rows] = await pool.execute(`SELECT ${shipmentFields}, a.driver_id, u.name AS driver_name,
      l.received_at AS location_received_at ${shipmentJoin}
    LEFT JOIN delivery_assignments a ON a.active_shipment_id = s.id
    LEFT JOIN users u ON u.id = a.driver_id
    LEFT JOIN tracking_sessions t ON t.active_assignment_id = a.id
    LEFT JOIN delivery_location_latest l ON l.session_id = t.id
    WHERE (? IS NULL OR s.id < ?) AND (? IS NULL OR s.status = ?) ORDER BY s.id DESC LIMIT 26`,
  [before, before, status, status]);
  return { shipments: rows.slice(0, 25), nextCursor: rows.length > 25 ? rows[24].id : null };
}

export async function bookShipment(orderId, sellerId) {
  return transaction(async (connection) => {
    const order = await lockOrder(connection, orderId);
    if (order.seller_id !== sellerId) throw new ApiError(404, "Seller order not found.");
    const [[shipment]] = await connection.execute("SELECT * FROM shipments WHERE order_id = ? FOR UPDATE", [orderId]);
    if (!shipment) throw new ApiError(404, "This order has no home-delivery shipment.");
    if (!["created", "cancelled"].includes(shipment.status)) return shipment.id;
    const [[event]] = await connection.execute("SELECT status FROM order_events WHERE order_id = ? ORDER BY id DESC LIMIT 1", [orderId]);
    if (shipment.status !== "created" || order.order_status !== "processing" || event?.status !== "ready_for_dispatch") {
      throw new ApiError(409, "Mark the order ready for dispatch before booking its shipment.");
    }
    await shipmentEvent(connection, shipment, order, "booked");
    return shipment.id;
  });
}

export async function registerAgent(userId, active, audit) {
  return transaction(async (connection) => {
    const [[user]] = await connection.execute("SELECT id FROM users WHERE id = ? AND status = 'active' AND role IN ('customer','seller') FOR UPDATE", [userId]);
    if (!user) throw new ApiError(404, "An active marketplace account is required for a delivery agent.");
    await connection.execute(`INSERT INTO delivery_agents (user_id, active) VALUES (?, ?) AS incoming
      ON DUPLICATE KEY UPDATE active = incoming.active`, [userId, active]);
    if (!active) {
      const [[assignment]] = await connection.execute(`SELECT id FROM delivery_assignments WHERE driver_id = ?
        AND status IN ('assigned','accepted') LIMIT 1`, [userId]);
      if (assignment) throw new ApiError(409, "Reassign or revoke the driver's active deliveries first.");
    }
    await audit(connection);
  });
}

export async function assignDriver(shipmentId, driverId, audit) {
  return transaction(async (connection) => {
    const { shipment, order } = await lockShipment(connection, shipmentId);
    if (shipment.provider !== "manual" || !["booked", "picked_up", "in_transit", "out_for_delivery", "exception"].includes(shipment.status)) {
      throw new ApiError(409, "Book this manual shipment before assigning a driver.");
    }
    const [[current]] = await connection.execute("SELECT id, driver_id FROM delivery_assignments WHERE active_shipment_id = ? FOR UPDATE", [shipmentId]);
    if (driverId) {
      if (driverId === order.buyer_id) throw new ApiError(409, "A buyer cannot deliver their own order.");
      const [[agent]] = await connection.execute(`SELECT a.user_id FROM delivery_agents a JOIN users u ON u.id = a.user_id
        WHERE a.user_id = ? AND a.active = 1 AND u.status = 'active' FOR UPDATE OF a`, [driverId]);
      if (!agent) throw new ApiError(404, "Active delivery agent not found.");
      if (current?.driver_id === driverId) return current.id;
    }
    if (current) {
      await stopAssignmentTracking(connection, current.id);
      await connection.execute("UPDATE delivery_assignments SET status = 'revoked' WHERE id = ?", [current.id]);
      await notify(connection, current.driver_id, "delivery.assignment.updated", current.id);
      await notify(connection, order.buyer_id, "shipment.location.unavailable", shipment.id);
    }
    let assignmentId = null;
    if (driverId) {
      const [result] = await connection.execute("INSERT INTO delivery_assignments (shipment_id, driver_id) VALUES (?, ?)", [shipmentId, driverId]);
      assignmentId = result.insertId;
      await notify(connection, driverId, "delivery.assignment.updated", assignmentId);
    }
    await audit(connection);
    return assignmentId;
  });
}

async function lockAssignment(connection, assignmentId, driverId) {
  const [[ref]] = await connection.execute("SELECT shipment_id FROM delivery_assignments WHERE id = ? AND driver_id = ?", [assignmentId, driverId]);
  if (!ref) throw new ApiError(404, "Assignment not found.");
  const shipment = await lockShipment(connection, ref.shipment_id);
  const [[assignment]] = await connection.execute(`SELECT a.* FROM delivery_assignments a JOIN delivery_agents d ON d.user_id = a.driver_id
    WHERE a.id = ? AND d.active = 1 AND a.driver_id = ? FOR UPDATE OF a`, [assignmentId, driverId]);
  if (!assignment) throw new ApiError(404, "Active driver assignment not found.");
  return { ...shipment, assignment };
}

export async function listAssignments(driverId, id = null) {
  const [assignments] = await pool.execute(`SELECT a.id, a.status AS assignment_status, ${shipmentFields.replace("s.id,", "s.id AS shipment_id,")},
    IF(a.status = 'accepted', o.delivery_address, NULL) AS address, IF(a.status = 'accepted', t.id, NULL) AS tracking_session
    ${shipmentJoin} JOIN delivery_assignments a ON a.shipment_id = s.id
    JOIN delivery_agents d ON d.user_id = a.driver_id AND d.active = 1
    LEFT JOIN tracking_sessions t ON t.active_assignment_id = a.id
    WHERE a.driver_id = ? AND (? IS NULL OR a.id = ?) AND a.status IN ('assigned','accepted','completed')
    ORDER BY a.id DESC LIMIT 50`, [driverId, id, id]);
  if (id && !assignments.length) throw new ApiError(404, "Assignment not found.");
  return assignments;
}

export async function acceptAssignment(id, driverId) {
  return transaction(async (connection) => {
    const { assignment } = await lockAssignment(connection, id, driverId);
    if (assignment.status === "accepted") return;
    if (assignment.status !== "assigned") throw new ApiError(409, "This assignment cannot be accepted.");
    await connection.execute("UPDATE delivery_assignments SET status = 'accepted' WHERE id = ?", [id]);
    await notify(connection, driverId, "delivery.assignment.updated", id);
  });
}

async function beginDelivery(connection, shipment, order, assignment) {
  if (assignment.status !== "accepted" || !["booked", "picked_up", "in_transit", "out_for_delivery", "exception"].includes(shipment.status)) {
    throw new ApiError(409, "Accept an active assignment before starting delivery.");
  }
  if (shipment.status !== "out_for_delivery") await shipmentEvent(connection, shipment, order, "out_for_delivery");
  await orderShipped(connection, order);
}

export async function startDelivery(id, driverId) {
  return transaction(async (connection) => {
    const { shipment, order, assignment } = await lockAssignment(connection, id, driverId);
    await beginDelivery(connection, shipment, order, assignment);
  });
}

export async function reportDeliveryException(id, driverId, description) {
  return transaction(async (connection) => {
    const { shipment, order, assignment } = await lockAssignment(connection, id, driverId);
    if (assignment.status !== "accepted" || shipment.status !== "out_for_delivery") {
      throw new ApiError(409, "Only a driver on an active delivery can report an exception.");
    }
    await stopAssignmentTracking(connection, id);
    await shipmentEvent(connection, shipment, order, "exception", { description });
    await notify(connection, order.buyer_id, "shipment.location.unavailable", shipment.id);
  });
}

export async function startTracking(id, driverId) {
  return transaction(async (connection) => {
    const { shipment, order, assignment } = await lockAssignment(connection, id, driverId);
    await beginDelivery(connection, shipment, order, assignment);
    await stopAssignmentTracking(connection, id);
    await notify(connection, order.buyer_id, "shipment.location.unavailable", shipment.id);
    const sessionId = randomUUID();
    await connection.execute("INSERT INTO tracking_sessions (id, assignment_id, started_at) VALUES (?, ?, UTC_TIMESTAMP())", [sessionId, id]);
    return sessionId;
  });
}

export async function stopTracking(id, driverId, sessionId) {
  return transaction(async (connection) => {
    const { shipment, order, assignment } = await lockAssignment(connection, id, driverId);
    const [[session]] = await connection.execute("SELECT id FROM tracking_sessions WHERE id = ? AND active_assignment_id = ? FOR UPDATE", [sessionId, id]);
    if (assignment.status !== "accepted" || !session) return;
    await stopAssignmentTracking(connection, id);
    await notify(connection, order.buyer_id, "shipment.location.unavailable", shipment.id);
  });
}

export async function shareLocation(id, driverId, point) {
  const captured = new Date(point.capturedAt);
  const age = Date.now() - captured.getTime();
  if (age > 120_000 || age < -10_000) throw new ApiError(400, "Send a current device location.");
  return transaction(async (connection) => {
    const { shipment, order, assignment } = await lockAssignment(connection, id, driverId);
    const [[session]] = await connection.execute(`SELECT t.id, t.last_sequence, l.captured_at FROM tracking_sessions t
      LEFT JOIN delivery_location_latest l ON l.session_id = t.id
      WHERE t.id = ? AND t.active_assignment_id = ? FOR UPDATE OF t`, [point.sessionId, id]);
    if (assignment.status !== "accepted" || shipment.status !== "out_for_delivery" || !session) throw new ApiError(409, "Location sharing has ended.");
    if (point.sequence <= session.last_sequence || session.captured_at && captured <= session.captured_at) return false;
    await connection.execute("UPDATE tracking_sessions SET last_sequence = ? WHERE id = ?", [point.sequence, session.id]);
    await connection.execute(`INSERT INTO delivery_location_latest (session_id, latitude, longitude, accuracy_m, captured_at, received_at)
      VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(3)) AS incoming ON DUPLICATE KEY UPDATE latitude = incoming.latitude,
      longitude = incoming.longitude, accuracy_m = incoming.accuracy_m, captured_at = incoming.captured_at, received_at = incoming.received_at`,
    [session.id, point.latitude, point.longitude, point.accuracy, captured]);
    await notify(connection, order.buyer_id, "shipment.location.updated", shipment.id);
    return true;
  });
}

export async function collectCod(id, driverId, amount) {
  return transaction(async (connection) => {
    const { shipment, order, assignment } = await lockAssignment(connection, id, driverId);
    if (!["accepted", "completed"].includes(assignment.status) || !["out_for_delivery", "delivered"].includes(shipment.status)) {
      throw new ApiError(409, "Cash collection requires an authorized delivery in progress or completed.");
    }
    if (toPaise(order.total_amount) !== BigInt(amount)) throw new ApiError(400, "The collection amount must match the order total.");
    const [[stored]] = await connection.execute("SELECT assignment_id FROM cod_collections WHERE order_id = ?", [order.id]);
    if (stored?.assignment_id === id) return;
    if (stored || order.payment_status !== "pending") throw new ApiError(409, "This payment is already settled.");
    await connection.execute("INSERT INTO cod_collections (order_id, assignment_id, amount_paise) VALUES (?, ?, ?)", [order.id, id, amount]);
    await connection.execute("UPDATE orders SET payment_status = 'paid' WHERE id = ?", [order.id]);
    await notify(connection, order.buyer_id, "order.updated", order.id);
  });
}

export async function completeDelivery(id, driverId, proof) {
  return transaction(async (connection) => {
    const { shipment, order, assignment } = await lockAssignment(connection, id, driverId);
    if (assignment.status === "completed" && shipment.status === "delivered") return;
    if (assignment.status !== "accepted" || shipment.status !== "out_for_delivery") throw new ApiError(409, "This shipment is not out for delivery.");
    await connection.execute("INSERT INTO delivery_proofs (shipment_id, assignment_id, recipient_name, note) VALUES (?, ?, ?, ?)",
      [shipment.id, id, proof.recipientName, proof.note || null]);
    await stopAssignmentTracking(connection, id);
    await connection.execute("UPDATE delivery_assignments SET status = 'completed' WHERE id = ?", [id]);
    await shipmentEvent(connection, shipment, order, "delivered");
    await orderDelivered(connection, order);
    await notify(connection, order.buyer_id, "shipment.location.unavailable", shipment.id);
  });
}

export async function linkCarrier(shipmentId, input, audit) {
  return transaction(async (connection) => {
    const { shipment, order } = await lockShipment(connection, shipmentId);
    if (shipment.status !== "booked") throw new ApiError(409, "Link the carrier before the shipment leaves.");
    const [[assigned]] = await connection.execute("SELECT id FROM delivery_assignments WHERE active_shipment_id = ?", [shipmentId]);
    if (assigned) throw new ApiError(409, "Revoke the manual driver assignment first.");
    const [[job]] = await connection.execute(`SELECT id FROM carrier_jobs WHERE shipment_id = ? AND state IN ('queued','running') LIMIT 1`, [shipmentId]);
    if (job) throw new ApiError(409, "Wait for the queued carrier action before linking a booking.");
    try {
      await connection.execute(`UPDATE shipments SET provider = 'shiprocket', carrier = ?, tracking_number = ?,
        provider_shipment_id = ?, eta = ? WHERE id = ?`, [input.carrier, input.trackingNumber, input.providerShipmentId ?? null,
        input.eta ? new Date(input.eta) : null, shipmentId]);
    } catch (error) {
      if (error.code === "ER_DUP_ENTRY") throw new ApiError(409, "This carrier reference belongs to another shipment.");
      throw error;
    }
    await connection.execute("UPDATE carrier_jobs SET state = 'done' WHERE shipment_id = ? AND kind = 'book' AND state = 'review'", [shipmentId]);
    await notify(connection, order.buyer_id, "shipment.updated", shipmentId);
    await audit(connection);
  });
}

const deliveryProgress = ["created", "booked", "picked_up", "in_transit", "out_for_delivery", "delivered"];

export async function applyCarrierUpdate(connection, event) {
  const [[ref]] = await connection.execute("SELECT id FROM shipments WHERE provider = 'shiprocket' AND tracking_number = ?", [event.trackingNumber]);
  if (!ref) return "unlinked";
  const { shipment, order } = await lockShipment(connection, ref.id);
  if (shipment.tracking_number !== event.trackingNumber) return "unlinked";
  if (["delivered", "cancelled"].includes(shipment.status)) return "terminal";

  const [[latest]] = await connection.execute(`SELECT occurred_at, status, locality FROM shipment_events WHERE shipment_id = ?
    AND status NOT IN ('created','booked') ORDER BY occurred_at DESC, id DESC LIMIT 1`, [shipment.id]);
  const eventTime = new Date(event.occurredAt);
  if (latest && eventTime < latest.occurred_at) return "older_event";
  if (event.status === "cancelled" && shipment.status === "booked" && order.payment_status === "pending") {
    await cancelSellerOrder(connection, order, "cancelled", "Carrier confirmed cancellation before dispatch.", true);
    return "applied";
  }
  if (event.status === "cancelled") event = { ...event, status: "exception" };
  if (latest && eventTime.getTime() === latest.occurred_at.getTime() && latest.status === event.status && latest.locality === event.locality) {
    return "unchanged";
  }
  const [[previous]] = await connection.execute(`SELECT status FROM shipment_events WHERE shipment_id = ?
    AND status <> 'exception' ORDER BY occurred_at DESC, id DESC LIMIT 1`, [shipment.id]);
  if (event.status !== "exception" && deliveryProgress.indexOf(event.status) < deliveryProgress.indexOf(previous?.status)) {
    return "no_forward_progress";
  }
  if (event.eta) await connection.execute("UPDATE shipments SET eta = ? WHERE id = ?", [new Date(event.eta), shipment.id]);
  await shipmentEvent(connection, shipment, order, event.status, { ...event, occurredAt: eventTime });
  if (event.status === "delivered") await orderDelivered(connection, order);
  else if (deliveryProgress.indexOf(event.status) >= deliveryProgress.indexOf("picked_up")) await orderShipped(connection, order);
  return "applied";
}
