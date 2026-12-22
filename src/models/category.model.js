import pool from "../config/db.js";
import { publicProductConditions } from "./product.model.js";

export const getAllCategories = async () => {
  const [rows] = await pool.execute(
    `SELECT
        c.id,
        c.name,
        c.slug,
        c.image,
        c.description,

        (
          SELECT COUNT(*)
          FROM products p
          INNER JOIN seller_profiles sp
            ON p.seller_id = sp.id
          INNER JOIN users u
            ON sp.user_id = u.id
          WHERE p.category_id = c.id
            AND ${publicProductConditions}
        ) AS product_count

     FROM categories c
     WHERE c.status = 'active'
     ORDER BY c.name ASC`
  );

  return rows;
};

export const getCategoryById = async (id) => {
  const [rows] = await pool.execute(
    `SELECT id, name, slug, image, description
     FROM categories
     WHERE id = ?
       AND status = 'active'`,
    [id]
  );

  return rows[0] || null;
};
