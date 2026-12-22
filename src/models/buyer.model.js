import pool from "../config/db.js";

export const getBuyerProfile = async (userId) => {
  const [rows] = await pool.execute(
    `SELECT
        bp.id AS buyer_profile_id,
        bp.user_id,
        bp.preferred_location,
        u.name,
        u.email,
        u.phone,
        u.avatar,
        u.role,
        u.created_at
     FROM buyer_profiles bp
     INNER JOIN users u ON bp.user_id = u.id
     WHERE bp.user_id = ?
       AND u.status = 'active'`,
    [userId]
  );

  return rows[0] || null;
};

export const updateBuyerProfile = async (
  userId,
  preferredLocation
) => {
  await pool.execute(
    `UPDATE buyer_profiles
     SET preferred_location = ?
     WHERE user_id = ?`,
    [preferredLocation || null, userId]
  );

  return getBuyerProfile(userId);
};

export const getBuyerStats = async (userId) => {
  const [rows] = await pool.execute(
    `SELECT
      (SELECT COUNT(*) FROM orders
       WHERE buyer_id = ?) AS total_orders,

      (SELECT COUNT(*) FROM orders
       WHERE buyer_id = ?
       AND order_status = 'completed') AS completed_orders,

      (SELECT COUNT(*) FROM wishlist
       WHERE user_id = ?) AS wishlist_count,

      (SELECT COUNT(*) FROM user_addresses
       WHERE user_id = ?) AS address_count`,

    [userId, userId, userId, userId]
  );

  return rows[0];
};