import pool from "../config/db.js";
import { publicProductConditions } from "./product.model.js";

export const getWishlist = async (userId) => {
  const [rows] = await pool.execute(
    `SELECT
        w.id AS wishlist_id,
        p.id,
        p.name,
        p.price,
        p.location,
        p.product_condition,
        p.status,
        w.created_at,

        (
          SELECT image_url
          FROM product_images
          WHERE product_id = p.id
          ORDER BY is_primary DESC, id ASC
          LIMIT 1
        ) AS image

     FROM wishlist w
     INNER JOIN products p ON w.product_id = p.id
     INNER JOIN seller_profiles sp ON p.seller_id = sp.id
     INNER JOIN users u ON sp.user_id = u.id
     INNER JOIN categories c ON p.category_id = c.id

     WHERE w.user_id = ?
       AND ${publicProductConditions}

     ORDER BY w.created_at DESC`,
    [userId]
  );

  return rows;
};

export const addWishlist = async (userId, productId) => {
  const [result] = await pool.execute(
    `INSERT INTO wishlist (user_id, product_id)
     SELECT ?, p.id
     FROM products p
     INNER JOIN seller_profiles sp ON p.seller_id = sp.id
     INNER JOIN users u ON sp.user_id = u.id
     INNER JOIN categories c ON p.category_id = c.id
     WHERE p.id = ?
       AND ${publicProductConditions}

     ON DUPLICATE KEY UPDATE
       product_id = wishlist.product_id`,
    [userId, productId]
  );

  return result;
};

export const removeWishlist = async (userId, productId) => {
  await pool.execute(
    `DELETE FROM wishlist
     WHERE user_id = ?
       AND product_id = ?`,
    [userId, productId]
  );
};
