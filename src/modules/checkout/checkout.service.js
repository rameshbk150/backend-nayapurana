import { randomUUID } from "node:crypto";
import env from "../../config/env.js";
import pool from "../../config/db.js";
import { makeOrderGroups } from "../../models/order.model.js";
import { getCheckoutProducts } from "../../models/product.model.js";
import { formatAmount, maximumOrderPaise } from "../../shared/money.js";
import { notify, transaction } from "../../shared/operations.js";
import ApiError from "../../utils/ApiError.js";
import { getOwnedAddress } from "../addresses/addresses.service.js";

const serviceable = new Set(env.MANUAL_DELIVERY_PINCODES.split(",").map((value) => value.trim()).filter(Boolean));
const quoteLifetimeMinutes = 15;

function deliveryFee(mode, address) {
  if (mode === "local_pickup") return 0n;
  if (!serviceable.has(address?.pincode)) throw new ApiError(409, "Home delivery is unavailable at this PIN code.");
  return BigInt(env.MANUAL_DELIVERY_FEE_PAISE);
}

function summarize(groups, fee) {
  return Array.from(groups, ([sellerId, { lines, total }]) => ({
    sellerId, lines, subtotalPaise: total.toString(), deliveryPaise: fee.toString(), totalPaise: (total + fee).toString(),
  }));
}

export async function createQuote(buyerId, input) {
  const address = input.deliveryType === "home_delivery"
    ? await getOwnedAddress(buyerId, input.addressId)
    : null;
  const fee = deliveryFee(input.deliveryType, address);
  const products = await getCheckoutProducts(input.items.map(({ product_id }) => product_id));
  const prices = new Map(products.map(({ id, price }) => [id, price]));
  const items = input.items.map((item) => ({ ...item, unit_price: prices.get(item.product_id) }));
  const groups = summarize(makeOrderGroups(items, products, buyerId), fee);
  if (groups.some(({ totalPaise }) => BigInt(totalPaise) > maximumOrderPaise)) {
    throw new ApiError(400, "The total for one seller is too large. Reduce the quantity and try again.");
  }
  const quote = {
    currency: "INR", items, groups, address, deliveryType: input.deliveryType,
    totalPaise: groups.reduce((total, group) => total + BigInt(group.totalPaise), 0n).toString(),
  };
  const id = randomUUID();
  const expiry = new Date(Date.now() + quoteLifetimeMinutes * 60_000);
  await pool.execute("INSERT INTO checkout_quotes (id, buyer_id, snapshot, expires_at) VALUES (?, ?, ?, ?)",
    [id, buyerId, JSON.stringify(quote), expiry]);
  return { id, expiresAt: expiry.toISOString(), ...quote };
}

async function lockBuyer(connection, buyerId) {
  const [[buyer]] = await connection.execute(
    "SELECT id FROM users WHERE id = ? AND status = 'active' AND role IN ('customer','seller') FOR UPDATE", [buyerId]);
  if (!buyer) throw new ApiError(403, "A buyer account is required to place orders.");
}

export async function findAttempt(buyerId, key, connection = pool) {
  const [[result]] = await connection.execute(
    "SELECT id, quote_id FROM buyer_orders WHERE buyer_id = ? AND checkout_key = ?", [buyerId, key]);
  return result;
}

async function checkCart(connection, buyerId, items) {
  const [cart] = await connection.execute("SELECT product_id, quantity FROM cart_items WHERE user_id = ?", [buyerId]);
  const quantities = new Map(cart.map(({ product_id, quantity }) => [product_id, quantity]));
  if (items.some(({ product_id, quantity }) => quantities.get(product_id) !== quantity)) {
    const error = new ApiError(409, "Your saved cart changed. Review it before placing an order.");
    error.publicCode = "CART_CHANGED";
    throw error;
  }
}

async function insertSellerOrder(connection, buyerId, purchaseId, group, quote, index, sellerUserId) {
  const orderNumber = `NP-${purchaseId.toUpperCase()}-${index + 1}`;
  const [order] = await connection.execute(`INSERT INTO orders
    (buyer_id, seller_id, order_number, total_amount, delivery_type, delivery_address, order_status, payment_status)
    VALUES (?, ?, ?, ?, ?, ?, 'pending', 'pending')`, [buyerId, group.sellerId, orderNumber,
    formatAmount(BigInt(group.totalPaise)), quote.deliveryType, quote.address ? JSON.stringify(quote.address) : null]);

  const orderId = order.insertId;
  await connection.execute("INSERT INTO buyer_order_sellers (order_id, buyer_order_id, shipping_paise) VALUES (?, ?, ?)",
    [orderId, purchaseId, group.deliveryPaise]);
  await connection.query("INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price) VALUES ?",
    [group.lines.map(({ product_id, product_name, quantity, unit_price }) => [orderId, product_id, product_name, quantity, unit_price])]);
  await connection.query("INSERT INTO inventory_movements (order_id, product_id, kind, quantity) VALUES ?",
    [group.lines.map(({ product_id, quantity }) => [orderId, product_id, "allocation", quantity])]);
  await connection.execute("INSERT INTO order_events (order_id, status) VALUES (?, 'pending')", [orderId]);

  if (quote.deliveryType === "home_delivery") {
    const [shipment] = await connection.execute("INSERT INTO shipments (order_id) VALUES (?)", [orderId]);
    await connection.execute(`INSERT INTO shipment_events (shipment_id, status, occurred_at)
      VALUES (?, 'created', UTC_TIMESTAMP())`, [shipment.insertId]);
  }
  await notify(connection, sellerUserId, "order.updated", orderId);
}

export async function placeQuotedOrder(buyerId, quoteId, key) {
  return transaction(async (connection) => {
    await lockBuyer(connection, buyerId);
    const existing = await findAttempt(buyerId, key, connection);
    if (existing) {
      if (existing.quote_id !== quoteId) throw new ApiError(409, "This checkout key has already been used for another quote.");
      return { orderId: existing.id, created: false };
    }
    const [[stored]] = await connection.execute(`SELECT snapshot, expires_at > UTC_TIMESTAMP() AS current_quote
      FROM checkout_quotes WHERE id = ? AND buyer_id = ? FOR UPDATE`, [quoteId, buyerId]);
    if (!stored) throw new ApiError(404, "Checkout quote not found.");
    const [[used]] = await connection.execute("SELECT id FROM buyer_orders WHERE quote_id = ?", [quoteId]);
    if (used) throw new ApiError(409, "This quote already has an order. Resume the original checkout.");
    if (!stored.current_quote) throw new ApiError(409, "Your quote expired. Refresh it before placing the order.");
    const quote = stored.snapshot;
    await checkCart(connection, buyerId, quote.items);

    const products = await getCheckoutProducts(quote.items.map(({ product_id }) => product_id), connection);
    const fee = deliveryFee(quote.deliveryType, quote.address);
    const groups = summarize(makeOrderGroups(quote.items, products, buyerId), fee);
    if (groups.length !== quote.groups.length || groups.some((group, index) => {
      const prior = quote.groups[index];
      return prior.sellerId !== group.sellerId || prior.totalPaise !== group.totalPaise || prior.deliveryPaise !== group.deliveryPaise;
    })) throw new ApiError(409, "Order details changed. Review a new quote before placing the order.");

    const purchaseId = randomUUID();
    await connection.execute("INSERT INTO buyer_orders (id, buyer_id, checkout_key, quote_id) VALUES (?, ?, ?, ?)",
      [purchaseId, buyerId, key, quoteId]);
    const sellerUsers = new Map(products.map(({ seller_id, seller_user_id }) => [seller_id, seller_user_id]));
    for (const [index, group] of groups.entries()) {
      await insertSellerOrder(connection, buyerId, purchaseId, group, quote, index, sellerUsers.get(group.sellerId));
    }
    for (const { product_id, quantity } of quote.items) {
      await connection.execute("UPDATE products SET stock = stock - ? WHERE id = ?", [quantity, product_id]);
      await connection.execute("DELETE FROM cart_items WHERE user_id = ? AND product_id = ? AND quantity = ?", [buyerId, product_id, quantity]);
    }
    await notify(connection, buyerId, "order.updated", purchaseId);
    return { orderId: purchaseId, created: true };
  });
}
