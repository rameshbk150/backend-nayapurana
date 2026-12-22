import pool from "../../config/db.js";
import { notify, transaction } from "../../shared/operations.js";
import ApiError from "../../utils/ApiError.js";

export async function ownedConversation(userId, id, connection = pool, forUpdate = false) {
  const [[conversation]] = await connection.execute(`SELECT id, user_id, mode FROM support_conversations
    WHERE id = ? AND user_id = ? ${forUpdate ? "FOR UPDATE" : ""}`, [id, userId]);
  if (!conversation) throw new ApiError(404, "Support conversation not found.");
  return conversation;
}

export async function readMessages(id, connection = pool, limit = 100) {
  const [messages] = await connection.execute(`SELECT id, author, body, sources, created_at FROM support_messages
    WHERE conversation_id = ? ORDER BY id DESC LIMIT ?`, [id, limit]);
  return messages.reverse();
}

export async function createTicket(userId, input) {
  return transaction(async (connection) => {
    const conversation = await ownedConversation(userId, input.conversationId, connection, true);
    const [[existing]] = await connection.execute("SELECT id FROM support_tickets WHERE conversation_id = ?", [conversation.id]);
    if (existing) return { id: existing.id, created: false };
    if (conversation.mode !== "ai") throw new ApiError(409, "This support conversation is already closed.");
    if (input.orderId) {
      const [[item]] = await connection.execute("SELECT id FROM orders WHERE id = ? AND buyer_id = ?", [input.orderId, userId]);
      if (!item) throw new ApiError(404, "Order not found.");
    }
    const [ticket] = await connection.execute("INSERT INTO support_tickets (conversation_id, order_id, subject) VALUES (?, ?, ?)",
      [conversation.id, input.orderId ?? null, input.subject]);
    await connection.execute("INSERT INTO support_messages (conversation_id, author, body) VALUES (?, 'customer', ?)",
      [conversation.id, input.summary]);
    await connection.execute("INSERT INTO support_ticket_events (ticket_id, action) VALUES (?, 'opened')", [ticket.insertId]);
    await connection.execute("UPDATE support_conversations SET mode = 'queued' WHERE id = ?", [conversation.id]);
    await notify(connection, userId, "support.ticket.updated", ticket.insertId);
    return { id: ticket.insertId, created: true };
  });
}

export async function listTickets(userId, before) {
  const [rows] = await pool.execute(`SELECT t.id, t.conversation_id, t.subject, t.status, t.order_id, t.created_at
    FROM support_tickets t JOIN support_conversations c ON c.id = t.conversation_id
    WHERE c.user_id = ? AND (? IS NULL OR t.id < ?) ORDER BY t.id DESC LIMIT 26`, [userId, before, before]);
  return { tickets: rows.slice(0, 25), nextCursor: rows.length > 25 ? rows[24].id : null };
}

export async function getTicket(userId, id) {
  const [[ticket]] = await pool.execute(`SELECT t.id, t.subject, t.status, t.order_id, t.created_at, c.id AS conversation_id, c.mode
    FROM support_tickets t JOIN support_conversations c ON c.id = t.conversation_id WHERE t.id = ? AND c.user_id = ?`, [id, userId]);
  if (!ticket) throw new ApiError(404, "Support ticket not found.");
  return { ...ticket, messages: await readMessages(ticket.conversation_id) };
}

export async function listKnowledge(query = "", language = null) {
  const term = `%${query.replace(/[!%_]/g, "!$&")}%`;
  const [articles] = await pool.execute(`SELECT a.slug, a.language, v.version, v.title, LEFT(v.body, 300) AS excerpt
    FROM knowledge_articles a JOIN knowledge_article_versions v ON v.article_id = a.id AND v.version = a.published_version
    WHERE (? IS NULL OR a.language = ?) AND (v.title LIKE ? ESCAPE '!' OR v.body LIKE ? ESCAPE '!')
    ORDER BY (v.title LIKE ? ESCAPE '!') DESC, a.id DESC LIMIT 15`, [language, language, term, term, term]);
  return articles.map((article) => ({ ...article, url: `/support/knowledge/${article.slug}` }));
}

export async function readKnowledge(slug) {
  const [[article]] = await pool.execute(`SELECT a.slug, a.language, v.version, v.title, v.body
    FROM knowledge_articles a JOIN knowledge_article_versions v ON v.article_id = a.id AND v.version = a.published_version
    WHERE a.slug = ?`, [slug]);
  if (!article) throw new ApiError(404, "Help article not found.");
  return article;
}
