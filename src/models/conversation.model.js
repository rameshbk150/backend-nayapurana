import pool from "../config/db.js";
import ApiError from "../utils/ApiError.js";

export async function findConversationForUser(
  conversationId,
  userId,
  db = pool,
  lock = false
) {
  const [rows] = await db.execute(
    `SELECT
        CAST(c.id AS CHAR) AS id,
        c.product_id,
        c.buyer_id,
        c.seller_id,
        c.status,
        c.last_message_at,

        sp.user_id AS seller_user_id,

        buyer.name AS buyer_name,
        seller.name AS seller_name,

        buyer.avatar AS buyer_avatar,
        seller.avatar AS seller_avatar,

        buyer.status AS buyer_status,
        seller.status AS seller_status,

        p.name AS product_name,
        p.price AS product_price,
        p.status AS product_status,

        (
          SELECT image_url
          FROM product_images
          WHERE product_id = p.id
          ORDER BY is_primary DESC, id ASC
          LIMIT 1
        ) AS product_image

     FROM conversations c

     INNER JOIN products p
       ON p.id = c.product_id

     INNER JOIN seller_profiles sp
       ON sp.id = c.seller_id

     INNER JOIN users buyer
       ON buyer.id = c.buyer_id

     INNER JOIN users seller
       ON seller.id = sp.user_id

     WHERE c.id = ?

       AND (
         c.buyer_id = ?
         OR sp.user_id = ?
       )

     LIMIT 1 ${lock ? "FOR UPDATE" : ""}`,

    [conversationId, userId, userId]
  );

  return rows[0] || null;
}


export async function createConversation(
  productId,
  buyerId
) {
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [products] = await connection.execute(
      `SELECT
          p.id,
          p.seller_id,
          sp.user_id AS seller_user_id

       FROM products p

       INNER JOIN seller_profiles sp
         ON p.seller_id = sp.id

       INNER JOIN users u
         ON sp.user_id = u.id

       INNER JOIN categories cat
         ON cat.id = p.category_id

       WHERE p.id = ?
         AND p.status = 'available'
         AND p.stock > 0
         AND cat.status = 'active'
         AND sp.seller_status = 'active'
         AND sp.verification_status = 'verified'
         AND u.status = 'active'

       LIMIT 1
       FOR UPDATE`,

      [productId]
    );

    const product = products[0];

    if (!product) {
      throw new ApiError(
        404,
        "Product is not available."
      );
    }

    if (
      String(product.seller_user_id) === String(buyerId)
    ) {
      throw new ApiError(
        400,
        "You cannot chat with yourself."
      );
    }

    await connection.execute(
      `INSERT INTO conversations
        (product_id, buyer_id, seller_id)

       VALUES (?, ?, ?)

       ON DUPLICATE KEY UPDATE
         id = id`,

      [
        productId,
        buyerId,
        product.seller_id
      ]
    );

    const [rows] = await connection.execute(
      `SELECT CAST(id AS CHAR) AS id
       FROM conversations
       WHERE product_id = ?
         AND buyer_id = ?
         AND seller_id = ?`,

      [
        productId,
        buyerId,
        product.seller_id
      ]
    );

    const conversationId = rows[0].id;

    await connection.execute(
      `INSERT INTO conversation_reads
        (conversation_id, user_id)

       VALUES (?, ?), (?, ?)

       ON DUPLICATE KEY UPDATE
         user_id = user_id`,

      [
        conversationId,
        buyerId,
        conversationId,
        product.seller_user_id
      ]
    );

    const conversation =
      await findConversationForUser(
        conversationId,
        buyerId,
        connection
      );

    await connection.commit();

    return conversation;

  } catch (error) {
    await connection.rollback();
    throw error;

  } finally {
    connection.release();
  }
}


export async function getUserConversations(userId) {
  const [rows] = await pool.execute(
    `SELECT
        CAST(c.id AS CHAR) AS id,

        c.product_id,
        c.buyer_id,
        c.seller_id,
        c.status,
        c.last_message_at,

        p.name AS product_name,
        p.price AS product_price,

        sp.user_id AS seller_user_id,

        CASE
          WHEN c.buyer_id = ?
          THEN seller.name
          ELSE buyer.name
        END AS participant_name,

        CASE
          WHEN c.buyer_id = ?
          THEN seller.avatar
          ELSE buyer.avatar
        END AS participant_avatar,

        (
          SELECT image_url
          FROM product_images
          WHERE product_id = p.id
          ORDER BY is_primary DESC, id ASC
          LIMIT 1
        ) AS product_image,

        (
          SELECT m.message
          FROM messages m
          WHERE m.conversation_id = c.id
            AND m.deleted_at IS NULL
          ORDER BY m.id DESC
          LIMIT 1
        ) AS last_message,

        (
          SELECT COUNT(*)
          FROM messages m

          LEFT JOIN conversation_reads cr
            ON cr.conversation_id = c.id
            AND cr.user_id = ?

          WHERE m.conversation_id = c.id
            AND m.sender_id <> ?
            AND m.deleted_at IS NULL
            AND m.id > COALESCE(
              cr.last_read_message_id, 0
            )
        ) AS unread_count

     FROM conversations c

     INNER JOIN products p
       ON p.id = c.product_id

     INNER JOIN seller_profiles sp
       ON sp.id = c.seller_id

     INNER JOIN users buyer
       ON buyer.id = c.buyer_id

     INNER JOIN users seller
       ON seller.id = sp.user_id

     WHERE c.buyer_id = ?
       OR sp.user_id = ?

     ORDER BY
       COALESCE(
         c.last_message_at,
         c.created_at
       ) DESC,
       c.id DESC

     LIMIT 100`,

    [
      userId,
      userId,
      userId,
      userId,
      userId,
      userId
    ]
  );

  return rows;
}


export async function getUnreadCount(userId) {
  const [rows] = await pool.execute(
    `SELECT COUNT(*) AS unread_count

     FROM messages m

     INNER JOIN conversations c
       ON c.id = m.conversation_id

     INNER JOIN seller_profiles sp
       ON sp.id = c.seller_id

     LEFT JOIN conversation_reads cr
       ON cr.conversation_id = c.id
       AND cr.user_id = ?

     WHERE (
       c.buyer_id = ?
       OR sp.user_id = ?
     )

     AND m.sender_id <> ?
     AND m.deleted_at IS NULL

     AND m.id > COALESCE(
       cr.last_read_message_id,
       0
     )`,

    [userId, userId, userId, userId]
  );

  return Number(rows[0].unread_count);
}