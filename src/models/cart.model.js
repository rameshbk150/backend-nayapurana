import pool from "../config/db.js";
import ApiError from "../utils/ApiError.js";
import { getCheckoutProducts } from "./product.model.js";

const maxItems = 20;
const maxQuantity = 10000;

export async function getCart(userId) {
  const [items] = await pool.execute(
    "SELECT product_id AS id, quantity FROM cart_items WHERE user_id = ? ORDER BY id",
    [userId]
  );
  if (!items.length) return items;

  const products = await getCheckoutProducts(items.map(({ id }) => id));
  const byId = new Map(products.filter((product) => product.seller_user_id !== userId)
    .map((product) => [product.id, product]));

  return items.map((item) => {
    const product = byId.get(item.id);
    if (!product) return { ...item, available: false };

    const { name, price, stock, product_condition, location, image } = product;
    return { ...item, name, price, stock, product_condition, location, image, available: true };
  });
}

export async function writeCart(userId, items, mode) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    // Use the same buyer lock as checkout so a cart write cannot race its cleanup.
    await connection.execute("SELECT id FROM users WHERE id = ? FOR UPDATE", [userId]);
    const [current] = await connection.execute(
      "SELECT product_id, quantity FROM cart_items WHERE user_id = ?",
      [userId]
    );
    const quantities = new Map(current.map(({ product_id, quantity }) => [product_id, quantity]));
    const ids = items.filter(({ quantity }) => quantity > 0).map(({ product_id }) => product_id);
    const products = ids.length ? await getCheckoutProducts(ids, connection) : [];
    const byId = new Map(products.map((product) => [product.id, product]));
    const changes = new Map();

    if (mode === "replace") {
      for (const id of quantities.keys()) changes.set(id, 0);
      quantities.clear();
    }

    for (const { product_id: id, quantity } of items) {
      if (quantity === 0) {
        if (mode !== "merge") {
          quantities.delete(id);
          changes.set(id, 0);
        }
        continue;
      }

      const product = byId.get(id);
      if (!product || product.seller_user_id === userId) {
        if (mode === "merge") continue;
        throw new ApiError(409, "This item is unavailable for your cart.");
      }

      const stock = Math.min(product.stock, maxQuantity);
      if (mode === "merge") {
        if (!quantities.has(id) && quantities.size >= maxItems) continue;
        const merged = Math.max(quantities.get(id) ?? 0, Math.min(quantity, stock));
        quantities.set(id, merged);
        changes.set(id, merged);
      } else {
        if (quantity > stock) throw new ApiError(409, `Only ${stock} items are available.`);
        quantities.set(id, quantity);
        changes.set(id, quantity);
      }
    }

    if (quantities.size > maxItems) throw new ApiError(400, "Your cart can hold up to 20 different items.");

    const removals = [...changes].filter(([, quantity]) => quantity === 0).map(([id]) => id);
    if (removals.length) {
      await connection.execute(
        `DELETE FROM cart_items WHERE user_id = ? AND product_id IN (${removals.map(() => "?").join(",")})`,
        [userId, ...removals]
      );
    }
    const rows = [...changes].filter(([, quantity]) => quantity > 0)
      .map(([id, quantity]) => [userId, id, quantity]);
    if (rows.length) {
      await connection.query(
        "INSERT INTO cart_items (user_id, product_id, quantity) VALUES ? AS incoming " +
        "ON DUPLICATE KEY UPDATE quantity = incoming.quantity",
        [rows]
      );
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  return getCart(userId);
}
