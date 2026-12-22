import { createHash } from "node:crypto";
import pool from "../config/db.js";
import ApiError from "../utils/ApiError.js";
import { getCheckoutProducts } from "./product.model.js";

const orderColumns = "id, order_number, total_amount, delivery_type, order_status, payment_status, created_at";
const pageSize = 25;
const maximumTotal = 999999999999n;

function toPaise(amount) {
  return BigInt(amount.replace(".", ""));
}

function formatAmount(paise) {
  const digits = paise.toString().padStart(3, "0");
  return digits.slice(0, -2) + "." + digits.slice(-2);
}

async function attachItems(connection, orders) {
  if (!orders.length) return orders;

  const ids = orders.map((order) => order.id);
  const [items] = await connection.execute(
    "SELECT order_id, product_id, product_name, quantity, unit_price, subtotal FROM order_items" +
    " WHERE order_id IN (" + ids.map(() => "?").join(",") + ") ORDER BY id",
    ids
  );
  const byId = new Map(orders.map((order) => [order.id, { ...order, items: [] }]));
  for (const { order_id, ...item } of items) byId.get(order_id).items.push(item);
  return Array.from(byId.values());
}

export async function getBuyerOrders(buyerId, before) {
  const [rows] = await pool.execute(
    "SELECT " + orderColumns + " FROM orders WHERE buyer_id = ?" +
    (before ? " AND id < ?" : "") + " ORDER BY id DESC LIMIT ?",
    before ? [buyerId, before, pageSize + 1] : [buyerId, pageSize + 1]
  );
  const page = rows.slice(0, pageSize);
  return {
    orders: await attachItems(pool, page),
    nextCursor: rows.length > pageSize ? page.at(-1).id : null,
  };
}

function makeOrderGroups(items, products, buyerId) {
  const byId = new Map(products.map((product) => [product.id, product]));
  const groups = new Map();

  for (const item of items) {
    const product = byId.get(item.product_id);
    if (!product || product.stock < item.quantity || product.seller_user_id === buyerId) {
      throw new ApiError(409, "One or more items are unavailable in the requested quantity. Review your cart.");
    }
    if (product.price !== item.unit_price) {
      throw new ApiError(409, "An item price changed. Review the updated prices before ordering.");
    }

    const group = groups.get(product.seller_id) ?? { total: 0n, lines: [] };
    group.total += toPaise(product.price) * BigInt(item.quantity);
    if (group.total > maximumTotal) {
      throw new ApiError(400, "The total for one seller is too large. Reduce the quantity and try again.");
    }
    group.lines.push({ ...item, product_name: product.name });
    groups.set(product.seller_id, group);
  }

  return groups;
}

export async function placeBuyerOrder(buyerId, { request_id: requestId, from_cart: fromCart, items }) {
  const digest = createHash("sha256").update(buyerId + ":" + requestId).digest("hex");
  const prefix = "NP-" + digest.slice(0, 32).toUpperCase() + "-";
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();
    // Serialize checkout attempts for the buyer so a retry can see an earlier commit.
    const [[buyer]] = await connection.execute(
      "SELECT id FROM users WHERE id = ? AND status = 'active' AND role IN ('customer', 'seller') FOR UPDATE",
      [buyerId]
    );
    if (!buyer) throw new ApiError(403, "A buyer account is required to place orders.");

    const [existingOrders] = await connection.execute(
      "SELECT " + orderColumns + " FROM orders WHERE buyer_id = ? AND order_number LIKE ? ORDER BY id",
      [buyerId, prefix + "%"]
    );
    if (existingOrders.length) {
      const orders = await attachItems(connection, existingOrders);
      const lines = new Map(orders.flatMap((order) => order.items).map((item) => [item.product_id, item]));
      if (lines.size !== items.length || items.some(({ product_id, quantity, unit_price }) => {
        const existing = lines.get(product_id);
        return existing?.quantity !== quantity || existing.unit_price !== unit_price;
      })) {
        throw new ApiError(409, "This checkout reference has already been used for different items.");
      }
      await connection.commit();
      return { orders, created: false };
    }

    if (fromCart) {
      const [cart] = await connection.execute(
        "SELECT product_id, quantity FROM cart_items WHERE user_id = ?",
        [buyerId]
      );
      const quantities = new Map(cart.map(({ product_id, quantity }) => [product_id, quantity]));
      if (items.some(({ product_id, quantity }) => quantities.get(product_id) !== quantity)) {
        const error = new ApiError(409, "Your saved cart changed. Review it before placing an order.");
        error.publicCode = "CART_CHANGED";
        throw error;
      }
    }

    const products = await getCheckoutProducts(items.map((item) => item.product_id), connection);
    const groups = makeOrderGroups(items, products, buyerId);

    const ids = [];
    for (const [sellerId, { lines, total }] of groups) {
      const [order] = await connection.execute(
        "INSERT INTO orders (buyer_id, seller_id, order_number, total_amount, delivery_type, order_status, payment_status)" +
        " VALUES (?, ?, ?, ?, 'local_pickup', 'pending', 'pending')",
        [buyerId, sellerId, prefix + (ids.length + 1), formatAmount(total)]
      );
      ids.push(order.insertId);
      await connection.query(
        "INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price) VALUES ?",
        [lines.map((line) => [order.insertId, line.product_id, line.product_name, line.quantity, line.unit_price])]
      );
    }

    for (const { product_id, quantity } of items) {
      await connection.execute("UPDATE products SET stock = stock - ? WHERE id = ?", [quantity, product_id]);
      await connection.execute(
        "DELETE FROM cart_items WHERE user_id = ? AND product_id = ? AND quantity <= ?",
        [buyerId, product_id, quantity]
      );
      await connection.execute(
        "UPDATE cart_items SET quantity = quantity - ? WHERE user_id = ? AND product_id = ?",
        [quantity, buyerId, product_id]
      );
    }

    const [rows] = await connection.execute(
      "SELECT " + orderColumns + " FROM orders WHERE id IN (" + ids.map(() => "?").join(",") + ") ORDER BY id",
      ids
    );
    const orders = await attachItems(connection, rows);
    await connection.commit();
    return { orders, created: true };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
