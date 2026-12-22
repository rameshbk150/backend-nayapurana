import pool from "../config/db.js";
import { publicProductConditions } from "./product.model.js";

export const getSellerProfile = async (userId) => {
  const [rows] = await pool.execute(
    `SELECT
        sp.*,
        u.name,
        u.email,
        u.avatar,
        u.role
     FROM seller_profiles sp
     INNER JOIN users u ON sp.user_id = u.id
     WHERE sp.user_id = ?
       AND u.status = 'active'`,
    [userId]
  );

  return rows[0] || null;
};

export const updateSellerProfile = async (userId, data) => {
  await pool.execute(
    `UPDATE seller_profiles
     SET
        seller_type = ?,
        shop_name = ?,
        shop_description = ?,
        business_email = ?,
        business_phone = ?,
        gst_number = ?,
        location = ?,
        address = ?,
        city = ?,
        state = ?,
        pincode = ?,
        verification_status = 'pending',
        verified_at = NULL
     WHERE user_id = ?
       AND seller_status = 'active'`,
    [
      data.seller_type,
      data.shop_name || null,
      data.shop_description || null,
      data.business_email || null,
      data.business_phone || null,
      data.gst_number || null,
      data.location || null,
      data.address || null,
      data.city || null,
      data.state || null,
      data.pincode || null,
      userId,
    ]
  );

  return getSellerProfile(userId);
};

export const getSellerStats = async (sellerId) => {
  const [rows] = await pool.execute(
    `SELECT
      (SELECT COUNT(*) FROM products
       WHERE seller_id = ?
       AND status <> 'removed') AS total_products,

      (SELECT COUNT(*) FROM products p
       INNER JOIN categories c ON c.id = p.category_id
       INNER JOIN seller_profiles sp ON sp.id = p.seller_id
       INNER JOIN users u ON u.id = sp.user_id
       WHERE p.seller_id = ? AND ${publicProductConditions}) AS active_products,

      (SELECT COUNT(*) FROM orders
       WHERE seller_id = ?
       AND order_status = 'pending') AS pending_orders,

      (SELECT COUNT(*) FROM orders
       WHERE seller_id = ?
       AND order_status = 'completed') AS completed_orders,

      (SELECT COALESCE(SUM(total_amount), 0)
       FROM orders
       WHERE seller_id = ?
       AND order_status = 'completed'
       AND payment_status = 'paid') AS total_revenue`,

    [sellerId, sellerId, sellerId, sellerId, sellerId]
  );

  return rows[0];
};