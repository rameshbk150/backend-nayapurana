import pool from "../config/db.js";
import ApiError from "../utils/ApiError.js";

import {
  findConversationForUser
} from "./conversation.model.js";


export async function getConversationMessages(
  conversationId,
  userId,
  { before, limit = 50 }
) {
  const conversation =
    await findConversationForUser(
      conversationId,
      userId
    );

  if (!conversation) {
    throw new ApiError(
      404,
      "Conversation not found."
    );
  }

  const params = [conversationId];

  let beforeCondition = "";

  if (before) {
    beforeCondition = "AND m.id < ?";
    params.push(before);
  }

  params.push(limit);

  const [rows] = await pool.execute(
    `SELECT
        CAST(m.id AS CHAR) AS id,

        CAST(m.conversation_id AS CHAR)
          AS conversation_id,

        m.sender_id,
        m.client_message_id,
        m.message,
        m.message_type,
        m.created_at,

        u.name AS sender_name,
        u.avatar AS sender_avatar

     FROM messages m

     INNER JOIN users u
       ON u.id = m.sender_id

     WHERE m.conversation_id = ?

       AND m.deleted_at IS NULL

       ${beforeCondition}

     ORDER BY m.id DESC

     LIMIT ?`,

    params
  );

  return rows.reverse();
}


export async function createMessage(
  conversationId,
  senderId,
  data
) {
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const conversation =
      await findConversationForUser(
        conversationId,
        senderId,
        connection,
        true
      );

    if (!conversation) {
      throw new ApiError(
        404,
        "Conversation not found."
      );
    }

    if (conversation.status !== "active") {
      throw new ApiError(
        409,
        "Conversation is closed."
      );
    }

    if (
      conversation.buyer_status !== "active" ||
      conversation.seller_status !== "active"
    ) {
      throw new ApiError(
        403,
        "Messaging is unavailable."
      );
    }

    await connection.execute(
      `INSERT INTO messages
        (
          conversation_id,
          sender_id,
          client_message_id,
          message,
          message_type
        )

       VALUES (?, ?, ?, ?, 'text')

       ON DUPLICATE KEY UPDATE id = id`,

      [
        conversationId,
        senderId,
        data.client_message_id,
        data.message
      ]
    );

    const [rows] = await connection.execute(
      `SELECT
          CAST(m.id AS CHAR) AS id,

          CAST(m.conversation_id AS CHAR)
            AS conversation_id,

          m.sender_id,
          m.client_message_id,
          m.message,
          m.message_type,
          m.created_at,
          u.name AS sender_name

       FROM messages m

       INNER JOIN users u
         ON u.id = m.sender_id

       WHERE m.conversation_id = ?
         AND m.sender_id = ?
         AND m.client_message_id = ?`,

      [
        conversationId,
        senderId,
        data.client_message_id
      ]
    );

    const message = rows[0];

    if (message.message !== data.message) {
      throw new ApiError(
        409,
        "Message identifier already used."
      );
    }

    await connection.execute(
      `UPDATE conversations

       SET last_message_at = (
         SELECT MAX(created_at)
         FROM messages
         WHERE conversation_id = ?
       )

       WHERE id = ?`,

      [conversationId, conversationId]
    );

    await connection.commit();

    return {
      message,

      participantIds: [
        conversation.buyer_id,
        conversation.seller_user_id
      ]
    };

  } catch (error) {
    await connection.rollback();
    throw error;

  } finally {
    connection.release();
  }
}


export async function markMessagesAsRead(
  conversationId,
  userId,
  messageId
) {
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const conversation =
      await findConversationForUser(
        conversationId,
        userId,
        connection,
        true
      );

    if (!conversation) {
      throw new ApiError(
        404,
        "Conversation not found."
      );
    }

    const [rows] = await connection.execute(
      `SELECT id
       FROM messages
       WHERE id = ?
         AND conversation_id = ?
         AND deleted_at IS NULL`,

      [messageId, conversationId]
    );

    if (!rows.length) {
      throw new ApiError(
        404,
        "Message not found."
      );
    }

    await connection.execute(
      `INSERT INTO conversation_reads
        (
          conversation_id,
          user_id,
          last_read_message_id
        )

       VALUES (?, ?, ?)

       ON DUPLICATE KEY UPDATE

         last_read_message_id = GREATEST(
           COALESCE(last_read_message_id, 0),
           ?
         )`,

      [
        conversationId,
        userId,
        messageId,
        messageId
      ]
    );

    await connection.commit();

    return {
      conversationId,
      userId,
      messageId,

      participantIds: [
        conversation.buyer_id,
        conversation.seller_user_id
      ]
    };

  } catch (error) {
    await connection.rollback();
    throw error;

  } finally {
    connection.release();
  }
}