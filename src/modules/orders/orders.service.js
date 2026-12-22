import pool from "../../config/db.js";
import { attachItems } from "../../models/order.model.js";
import { toPaise } from "../../shared/money.js";
import { notify, transaction } from "../../shared/operations.js";
import ApiError from "../../utils/ApiError.js";

const pageSize = 25;
const fields = `o.id, o.order_number, o.order_status, o.payment_status, o.delivery_type, o.total_amount,
  o.created_at, sp.shop_name, l.buyer_order_id, CAST(COALESCE(l.shipping_paise, 0) AS CHAR) AS shipping_paise,
  s.id AS shipment_id, s.status AS shipment_status, s.carrier, s.tracking_number, s.eta`;
const joinedOrders = `FROM orders o JOIN seller_profiles sp ON sp.id = o.seller_id
  LEFT JOIN buyer_order_sellers l ON l.order_id = o.id LEFT JOIN shipments s ON s.order_id = o.id`;

export async function getBuyerPurchase(buyerId, id) {
  const group = typeof id === "string";
  const [rows] = await pool.execute(`SELECT ${fields}, o.delivery_address ${joinedOrders}
    WHERE o.buyer_id = ? AND ${group ? "l.buyer_order_id = ?" : "o.id = ? AND l.order_id IS NULL"} ORDER BY o.id`, [buyerId, id]);
  if (!rows.length) throw new ApiError(404, "Order not found.");
  const orders = await attachItems(pool, rows);
  return {
    id,
    created_at: rows[0].created_at,
    currency: "INR",
    totalPaise: rows.reduce((sum, row) => sum + toPaise(row.total_amount), 0n).toString(),
    activeTotalPaise: rows.filter(({ order_status }) => !["cancelled", "rejected"].includes(order_status))
      .reduce((sum, row) => sum + toPaise(row.total_amount), 0n).toString(),
    address: rows[0].delivery_address,
    orders: orders.map(({ delivery_address, ...order }) => order),
  };
}

export async function listBuyerPurchases(buyerId, before) {
  const [headers] = await pool.execute(`SELECT l.buyer_order_id, MAX(o.id) AS page_id, MAX(o.created_at) AS created_at,
    CAST(SUM(o.total_amount * 100) AS DECIMAL(20,0)) AS totalPaise, COUNT(*) AS sellerCount,
    SUM(o.order_status IN ('delivered','completed')) AS completedCount
    FROM orders o LEFT JOIN buyer_order_sellers l ON l.order_id = o.id WHERE o.buyer_id = ?
    GROUP BY l.buyer_order_id, IF(l.buyer_order_id IS NULL, o.id, NULL)
    HAVING (? IS NULL OR MAX(o.id) < ?) ORDER BY page_id DESC LIMIT ?`, [buyerId, before, before, pageSize + 1]);
  const page = headers.slice(0, pageSize);
  return {
    orders: page.map(({ buyer_order_id, page_id, ...order }) => ({ id: buyer_order_id ?? page_id, ...order })),
    nextCursor: headers.length > pageSize ? page.at(-1).page_id : null,
  };
}

export async function listSellerOrders(sellerId, before) {
  const [rows] = await pool.execute(`SELECT ${fields} ${joinedOrders}
    WHERE o.seller_id = ? AND (? IS NULL OR o.id < ?) ORDER BY o.id DESC LIMIT ?`, [sellerId, before, before, pageSize + 1]);
  return { orders: rows.slice(0, pageSize), nextCursor: rows.length > pageSize ? rows[pageSize - 1].id : null };
}

export async function inspectSellerOrder(orderId, sellerId = null) {
  const [[row]] = await pool.execute(`SELECT ${fields}, o.delivery_address, o.seller_id, u.name AS buyer_name
    ${joinedOrders} JOIN users u ON u.id = o.buyer_id WHERE o.id = ? AND (? IS NULL OR o.seller_id = ?)`,
    [orderId, sellerId, sellerId]);
  if (!row) throw new ApiError(404, "Seller order not found.");
  const [[item], [events]] = await Promise.all([
    attachItems(pool, [row]),
    pool.execute("SELECT status, reason, created_at FROM order_events WHERE order_id = ? ORDER BY id", [orderId]),
  ]);
  return { ...item, events };
}

export async function lockOrder(connection, id) {
  const [[order]] = await connection.execute("SELECT * FROM orders WHERE id = ? FOR UPDATE", [id]);
  if (!order) throw new ApiError(404, "Seller order not found.");
  return order;
}

export async function recordOrderChange(connection, order, status, reason = null) {
  await connection.execute("INSERT INTO order_events (order_id, status, reason) VALUES (?, ?, ?)", [order.id, status, reason]);
  const [[owners]] = await connection.execute(`SELECT sp.user_id, l.buyer_order_id FROM seller_profiles sp
    LEFT JOIN buyer_order_sellers l ON l.order_id = ? WHERE sp.id = ?`, [order.id, order.seller_id]);
  await notify(connection, order.buyer_id, "order.updated", owners.buyer_order_id ?? order.id);
  await notify(connection, owners.user_id, "order.updated", order.id);
}

export async function cancelSellerOrder(connection, order, status, reason, carrierConfirmed = false) {
  const [[shipment]] = await connection.execute("SELECT id, status FROM shipments WHERE order_id = ? FOR UPDATE", [order.id]);
  const cancellableShipment = carrierConfirmed ? ["created", "booked"] : ["created"];
  if (shipment && !cancellableShipment.includes(shipment.status)) throw new ApiError(409, "The shipment handoff has already started.");
  if (order.payment_status !== "pending") throw new ApiError(409, "Only pending payments can be voided by cancellation.");

  const [items] = await connection.execute("SELECT product_id, quantity FROM order_items WHERE order_id = ? ORDER BY product_id", [order.id]);
  for (const { product_id, quantity } of items) {
    await connection.execute("INSERT INTO inventory_movements (order_id, product_id, kind, quantity) VALUES (?, ?, 'restoration', ?)",
      [order.id, product_id, quantity]);
    await connection.execute("UPDATE products SET stock = stock + ? WHERE id = ?", [quantity, product_id]);
  }
  if (shipment) {
    await connection.execute("UPDATE shipments SET status = 'cancelled' WHERE id = ?", [shipment.id]);
    await connection.execute(`INSERT INTO shipment_events (shipment_id, status, occurred_at)
      VALUES (?, 'cancelled', UTC_TIMESTAMP())`, [shipment.id]);
    await notify(connection, order.buyer_id, "shipment.updated", shipment.id);
  }
  await connection.execute("UPDATE orders SET order_status = ? WHERE id = ?", [status, order.id]);
  await recordOrderChange(connection, order, status, reason);
}

const earlyStates = ["pending", "accepted", "processing"];
const transition = {
  confirm: { from: ["pending"], to: "accepted" },
  pack: { from: ["accepted"], to: "processing" },
  ready: { from: ["processing"], to: "ready_for_dispatch" },
  "complete-pickup": { from: ["ready_for_dispatch"], to: "completed" },
  reject: { from: earlyStates, to: "rejected" },
  cancel: { from: earlyStates, to: "cancelled" },
};

export async function changeSellerOrder(orderId, actor, action, reason, audit) {
  const rule = transition[action];
  if (!rule) throw new ApiError(400, "Unknown fulfillment action.");
  return transaction(async (connection) => {
    const order = await lockOrder(connection, orderId);
    if (actor.sellerId && order.seller_id !== actor.sellerId || actor.buyerId && order.buyer_id !== actor.buyerId) {
      throw new ApiError(404, "Seller order not found.");
    }
    if (actor.purchaseId) {
      const [[link]] = await connection.execute("SELECT buyer_order_id FROM buyer_order_sellers WHERE order_id = ?", [orderId]);
      if (link?.buyer_order_id !== actor.purchaseId) throw new ApiError(404, "Seller order not found.");
    }
    if (actor.legacy && actor.legacy !== orderId) throw new ApiError(404, "Seller order not found.");
    if (actor.legacy) {
      const [[link]] = await connection.execute("SELECT order_id FROM buyer_order_sellers WHERE order_id = ?", [orderId]);
      if (link) throw new ApiError(404, "Use the buyer order reference for this cancellation.");
    }
    if (action === "complete-pickup" && order.delivery_type !== "local_pickup") {
      throw new ApiError(409, "Complete home delivery using the shipment workflow.");
    }
    const [[latest]] = await connection.execute("SELECT status FROM order_events WHERE order_id = ? ORDER BY id DESC LIMIT 1", [orderId]);
    const state = order.order_status === "processing" && latest?.status === "ready_for_dispatch" ? latest.status : order.order_status;
    if (state === rule.to) return;
    const canCancelReady = ["cancel", "reject"].includes(action) && state === "ready_for_dispatch";
    if (!rule.from.includes(state) && !canCancelReady) throw new ApiError(409, "This action is unavailable for the current order status.");

    if (["cancel", "reject"].includes(action)) {
      await cancelSellerOrder(connection, order, rule.to, reason);
    } else {
      if (action !== "ready") await connection.execute("UPDATE orders SET order_status = ? WHERE id = ?", [rule.to, orderId]);
      await recordOrderChange(connection, order, rule.to);
    }
    if (audit) await audit(connection);
  });
}
