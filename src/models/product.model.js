import pool from "../config/db.js";
import ApiError from "../utils/ApiError.js";
import { isCheckoutAvailable } from "../utils/checkout-eligibility.js";
import { MAX_PRODUCT_IMAGES } from "../services/product-images.service.js";

const primaryProductImage = `(
  SELECT pi.image_url
  FROM product_images pi
  WHERE pi.product_id = p.id
  ORDER BY pi.is_primary DESC, pi.id ASC
  LIMIT 1
) AS image`;

const publicProductSelect = `
  SELECT
    p.*,
    c.name AS category_name,
    c.slug AS category_slug,
    u.name AS seller_name,
    sp.user_id AS seller_user_id,
    sp.shop_name,
    sp.seller_type,
    ${primaryProductImage}

  FROM products p

  INNER JOIN categories c
    ON p.category_id = c.id

  INNER JOIN seller_profiles sp
    ON p.seller_id = sp.id

  INNER JOIN users u
    ON sp.user_id = u.id
`;

const activeListingSource = `
  c.status = 'active'
  AND sp.seller_status = 'active'
  AND u.role = 'seller'
  AND u.status = 'active'
`;

export const publicProductConditions = `
  p.status = 'available'
  AND p.stock > 0
  AND sp.verification_status = 'verified'
  AND ${activeListingSource}
`;

export async function getCheckoutProducts(ids, connection) {
  const [rows] = await (connection ?? pool).execute(
    `SELECT p.id, p.name, p.description, p.brand, p.price, p.stock, p.seller_id, p.product_condition, p.location,
            sp.user_id AS seller_user_id, c.name AS category_name, c.slug AS category_slug,
            ${primaryProductImage}
     FROM products p
     INNER JOIN categories c ON p.category_id = c.id
     INNER JOIN seller_profiles sp ON p.seller_id = sp.id
     INNER JOIN users u ON sp.user_id = u.id
     WHERE p.id IN (${ids.map(() => "?").join(",")})
       AND ${publicProductConditions}
     ORDER BY p.id
     ${connection ? "FOR UPDATE OF p" : ""}`,
    ids
  );
  return rows.filter(isCheckoutAvailable);
}

export const PRODUCT_PAGE_SIZE = 50;

export const getProducts = async (filters = {}, limit = PRODUCT_PAGE_SIZE) => {
  const conditions = [publicProductConditions];
  const values = [];

  if (filters.search) {
    conditions.push(
      "(p.name LIKE ? OR p.description LIKE ?)"
    );

    values.push(
      `%${filters.search}%`,
      `%${filters.search}%`
    );
  }

  if (filters.category_id) {
    conditions.push("p.category_id = ?");
    values.push(filters.category_id);
  }

  if (filters.condition) {
    conditions.push("p.product_condition = ?");
    values.push(filters.condition);
  }

  if (filters.city) {
    conditions.push("p.city = ?");
    values.push(filters.city);
  }

  if (filters.min_price !== undefined) {
    conditions.push("p.price >= ?");
    values.push(filters.min_price);
  }

  if (filters.max_price !== undefined) {
    conditions.push("p.price <= ?");
    values.push(filters.max_price);
  }

  if (filters.before) {
    const [[cursor]] = await pool.execute(
      "SELECT id, created_at FROM products WHERE id = ?",
      [filters.before]
    );
    if (!cursor) return [];

    conditions.push("(p.created_at, p.id) < (?, ?)");
    values.push(cursor.created_at, cursor.id);
  }

  const sorts = {
    latest: "p.created_at DESC, p.id DESC",
    price_low: "p.price ASC, p.id ASC",
    price_high: "p.price DESC, p.id DESC",
  };

  const sort = sorts[filters.sort] || sorts.latest;

  const [rows] = await pool.execute(
    `${publicProductSelect}
     WHERE ${conditions.join(" AND ")}
     ORDER BY ${sort}
     LIMIT ?`,
    [...values, limit]
  );

  return rows;
};

export const getProductById = async (id) => {
  const [rows] = await pool.execute(
    `${publicProductSelect}
     WHERE p.id = ?
       AND ${publicProductConditions}`,
    [id]
  );

  if (!rows[0]) return null;

  const [images] = await pool.execute(
    `SELECT id, image_url, is_primary
     FROM product_images
     WHERE product_id = ?
     ORDER BY is_primary DESC, id ASC`,
    [id]
  );

  return {
    ...rows[0],
    images,
  };
};

export const getSellerProducts = async (sellerId) => {
  const [rows] = await pool.execute(
    `SELECT p.*, c.name AS category_name, c.status AS category_status,
        ${primaryProductImage},
        (SELECT COUNT(*) FROM product_images pi WHERE pi.product_id = p.id) AS image_count
     FROM products p
     INNER JOIN categories c ON p.category_id = c.id
     WHERE p.seller_id = ?
       AND p.status <> 'removed'
     ORDER BY p.created_at DESC`,
    [sellerId]
  );

  return rows;
};

async function withProductTransaction(writeProduct) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const product = await writeProduct(connection);
    await connection.commit();
    return product;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function appendProductImages(connection, productId, images) {
  if (!images.length) return;

  const [[{ count }]] = await connection.execute(
    "SELECT COUNT(*) AS count FROM product_images WHERE product_id = ?",
    [productId]
  );
  if (Number(count) + images.length > MAX_PRODUCT_IMAGES) {
    throw new ApiError(409, "A listing can have up to five photos. Refresh the listing and try again.");
  }

  const rows = images.map(({ url }, index) => [productId, url, Number(count) === 0 && index === 0]);
  await connection.query(
    "INSERT INTO product_images (product_id, image_url, is_primary) VALUES ?",
    [rows]
  );
}

export const createProduct = (sellerId, data, images = []) => withProductTransaction(async (connection) => {
  const [result] = await connection.execute(
    `INSERT INTO products
    (
      seller_id, category_id, name,
      description, price, original_price,
      product_condition, stock, brand,
      location, city, is_negotiable, status
    )
    SELECT sp.id, c.id, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft'
    FROM seller_profiles sp
    INNER JOIN users u ON sp.user_id = u.id
    INNER JOIN categories c ON c.id = ?
    WHERE sp.id = ?
      AND ${activeListingSource}`,
    [
      data.name,
      data.description,
      data.price,
      data.original_price ?? null,
      data.product_condition,
      data.stock,
      data.brand || null,
      data.location,
      data.city || null,
      data.is_negotiable,
      data.category_id,
      sellerId,
    ]
  );

  if (result.affectedRows !== 1) return null;
  await appendProductImages(connection, result.insertId, images);
  return { id: result.insertId, status: "draft" };
});

export const updateProduct = (id, sellerId, data, images = []) => withProductTransaction(async (connection) => {
  const [result] = await connection.execute(
    `UPDATE products
     SET category_id = ?,
         name = ?,
         description = ?,
         price = ?,
         original_price = ?,
         product_condition = ?,
         stock = ?,
         brand = ?,
         location = ?,
         city = ?,
         is_negotiable = ?,
         status = 'draft',
         approved_at = NULL

     WHERE id = ?
       AND seller_id = ?
       AND status IN ('draft', 'pending', 'available')`,
    [
      data.category_id,
      data.name,
      data.description,
      data.price,
      data.original_price ?? null,
      data.product_condition,
      data.stock,
      data.brand || null,
      data.location,
      data.city || null,
      data.is_negotiable,
      id,
      sellerId,
    ]
  );

  if (!result.affectedRows) return false;
  await appendProductImages(connection, id, images);
  return true;
});

export const publishProduct = async (id, sellerId) => {
  const [result] = await pool.execute(
    `UPDATE products p
     INNER JOIN seller_profiles sp ON p.seller_id = sp.id
     INNER JOIN categories c ON p.category_id = c.id
     INNER JOIN users u ON sp.user_id = u.id

     SET p.status = 'available'

     WHERE p.id = ?
       AND p.seller_id = ?
       AND p.status = 'draft'
       AND p.approved_at IS NOT NULL
       AND p.stock > 0
       AND sp.verification_status = 'verified'
       AND ${activeListingSource}`,
    [id, sellerId]
  );

  return result.affectedRows > 0;
};

export const deleteProduct = async (id, sellerId) => {
  const [result] = await pool.execute(
    `UPDATE products
     SET status = 'removed'
     WHERE id = ?
       AND seller_id = ?
       AND status IN ('draft', 'pending', 'available')`,
    [id, sellerId]
  );

  return result.affectedRows > 0;
};
