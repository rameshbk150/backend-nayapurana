const express = require('express');
const { z } = require('zod');
const db = require('../../config/db');
const authenticate = require('../../middleware/authenticate');
const { authorize, hasPermission } = require('../../middleware/authorize');
const csrf = require('../../middleware/csrf');
const ApiError = require('../../utils/ApiError');
const audit = require('../audit/audit.service');

const router = express.Router();
const reader = [authenticate, authorize('support.read')];
const responder = [csrf, authenticate, authorize('support.respond')];
const knowledgeWrite = [csrf, authenticate, authorize('support.knowledge')];
const status = z.enum(['open', 'in_progress', 'resolved']);
const staffId = z.string().regex(/^[1-9]\d{0,19}$/).refine((id) => BigInt(id) <= 18446744073709551615n);
const articleSchema = z.strictObject({
  title: z.string().trim().min(3).max(150), body: z.string().trim().min(10).max(16000),
  language: z.string().regex(/^[a-z]{2,3}(?:-[A-Z]{2})?$/), publish: z.boolean(),
});
const slugSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,99}$/);

const ticketColumns = `t.id, t.subject, t.status, t.order_id, t.conversation_id, CAST(t.assigned_to AS CHAR) AS assigned_to,
  a.name AS agent_name, u.name AS customer_name, t.created_at, c.mode, c.user_id`;
const ticketJoin = `FROM support_tickets t JOIN support_conversations c ON c.id = t.conversation_id
  JOIN users u ON u.id = c.user_id LEFT JOIN staff_accounts a ON a.id = t.assigned_to`;
const ticketScope = '(? = 1 OR t.assigned_to IS NULL OR t.assigned_to = CAST(? AS UNSIGNED))';
const scope = (req) => [Number(hasPermission(req.admin, 'support.assign')), String(req.admin.id)];

router.get('/agents', authenticate, authorize('support.assign'), async (req, res) => {
  const [agents] = await db.execute(`SELECT CAST(s.id AS CHAR) AS id, s.name FROM staff_accounts s
    JOIN staff_roles r ON r.id = s.role_id WHERE s.status = 'active' AND (r.role_key = 'super_admin' OR EXISTS (
      SELECT 1 FROM staff_role_permissions rp JOIN staff_permissions p ON p.id = rp.permission_id
      WHERE rp.role_id = s.role_id AND p.permission_key = 'support.respond')) ORDER BY s.name, s.id LIMIT 100`);
  res.json({ success: true, agents });
});

router.get(['/', '/tickets'], reader, async (req, res) => {
  const { pageCursor, parse } = await import('../../../shared/operations.js');
  const before = pageCursor(req.query.before);
  const filter = req.query.status === undefined ? null : parse(status, req.query.status);
  const [rows] = await db.execute(`SELECT ${ticketColumns} ${ticketJoin}
    WHERE ${ticketScope} AND (? IS NULL OR t.id < ?) AND (? IS NULL OR t.status = ?) ORDER BY t.id DESC LIMIT 26`,
  [...scope(req), before, before, filter, filter]);
  res.json({ success: true, items: rows.slice(0, 25), tickets: rows.slice(0, 25), nextCursor: rows.length > 25 ? rows[24].id : null });
});

router.get(['/tickets/:id', '/conversations/:conversationId'], reader, async (req, res) => {
  const { numericId, parse } = await import('../../../shared/operations.js');
  const { readMessages } = await import('../../../modules/support/support.service.js');
  const id = parse(numericId, req.params.id ?? req.params.conversationId);
  const [[ticket]] = await db.execute(`SELECT ${ticketColumns} ${ticketJoin}
    WHERE ${req.params.id ? 't.id' : 'c.id'} = ? AND ${ticketScope}`, [id, ...scope(req)]);
  if (!ticket) throw new ApiError(404, 'Support ticket not found');
  const [events] = await db.execute('SELECT action, created_at FROM support_ticket_events WHERE ticket_id = ? ORDER BY id', [ticket.id]);
  res.json({ success: true, ticket: { ...ticket, messages: await readMessages(ticket.conversation_id), events } });
});

async function lockTicket(connection, id, req) {
  const [[ref]] = await connection.execute('SELECT conversation_id FROM support_tickets WHERE id = ?', [id]);
  if (!ref) throw new ApiError(404, 'Support ticket not found');
  await connection.execute('SELECT id FROM support_conversations WHERE id = ? FOR UPDATE', [ref.conversation_id]);
  const [[ticket]] = await connection.execute(`SELECT ${ticketColumns} ${ticketJoin}
    WHERE t.id = ? AND ${ticketScope} FOR UPDATE OF t`, [id, ...scope(req)]);
  if (!ticket) throw new ApiError(404, 'Support ticket not found');
  return ticket;
}

router.patch('/tickets/:id', responder, async (req, res) => {
  const { numericId, notify, parse, transaction } = await import('../../../shared/operations.js');
  const id = parse(numericId, req.params.id);
  const input = parse(z.strictObject({ status, assignedTo: staffId.nullable().optional() }), req.body);
  const actorId = String(req.admin.id);
  await transaction(async (connection) => {
    const ticket = await lockTicket(connection, id, req);
    if (ticket.status === 'resolved') throw new ApiError(409, 'This ticket is resolved');
    const assignee = input.assignedTo === undefined ? ticket.assigned_to ?? actorId : input.assignedTo;
    if (input.status === 'resolved' && !assignee || input.status === 'in_progress' && !assignee) {
      throw new ApiError(400, 'Select an assignee for this ticket status');
    }
    if (assignee !== actorId && !hasPermission(req.admin, 'support.assign')) throw new ApiError(403, 'Only support managers can transfer a ticket');
    if (assignee) {
      const [[eligible]] = await connection.execute(`SELECT s.id FROM staff_accounts s JOIN staff_roles r ON r.id = s.role_id
        WHERE s.id = CAST(? AS UNSIGNED) AND s.status = 'active' AND (r.role_key = 'super_admin' OR EXISTS (
          SELECT 1 FROM staff_role_permissions rp JOIN staff_permissions p ON p.id = rp.permission_id
          WHERE rp.role_id = s.role_id AND p.permission_key = 'support.respond'))`, [assignee]);
      if (!eligible) throw new ApiError(400, 'The assignee must be an active support agent');
    }
    const mode = input.status === 'resolved' ? 'resolved' : assignee ? 'human' : 'queued';
    await connection.execute('UPDATE support_tickets SET status = ?, assigned_to = ? WHERE id = ?', [input.status, assignee, id]);
    await connection.execute('UPDATE support_conversations SET mode = ? WHERE id = ?', [mode, ticket.conversation_id]);
    await connection.execute('INSERT INTO support_ticket_events (ticket_id, staff_id, action) VALUES (?, ?, ?)', [id, actorId, input.status]);
    await notify(connection, ticket.user_id, 'support.ticket.updated', id);
    await audit.record(req, { action: 'support.ticket_updated', resource: 'support_ticket', resourceId: String(id), details: input }, connection);
  });
  res.json({ success: true });
});

router.post('/tickets/:id/replies', responder, async (req, res) => {
  const { numericId, notify, parse, transaction } = await import('../../../shared/operations.js');
  const id = parse(numericId, req.params.id);
  const { message } = parse(z.strictObject({ message: z.string().trim().min(1).max(3000) }), req.body);
  await transaction(async (connection) => {
    const ticket = await lockTicket(connection, id, req);
    if (ticket.mode !== 'human' || ticket.assigned_to !== String(req.admin.id)) throw new ApiError(409, 'Take ownership of the ticket before replying');
    await connection.execute("INSERT INTO support_messages (conversation_id, author, body) VALUES (?, 'staff', ?)", [ticket.conversation_id, message]);
    await connection.execute("INSERT INTO support_ticket_events (ticket_id, staff_id, action) VALUES (?, ?, 'reply')", [id, req.admin.id]);
    await notify(connection, ticket.user_id, 'support.message.created', ticket.conversation_id);
  });
  res.status(201).json({ success: true });
});

router.get('/knowledge', authenticate, authorize('support.knowledge'), async (req, res) => {
  const [articles] = await db.execute(`SELECT a.slug, a.language, a.published_version, v.version, v.title, v.body FROM knowledge_articles a
    JOIN knowledge_article_versions v ON v.article_id = a.id AND v.version = (SELECT MAX(version) FROM knowledge_article_versions WHERE article_id = a.id)
    ORDER BY a.id DESC LIMIT 100`);
  res.json({ success: true, articles });
});
router.put('/knowledge/:slug', knowledgeWrite, async (req, res) => {
  const { parse, transaction } = await import('../../../shared/operations.js');
  const slug = parse(slugSchema, req.params.slug);
  const article = parse(articleSchema, req.body);
  await transaction(async (connection) => {
    await connection.execute(`INSERT INTO knowledge_articles (slug, language) VALUES (?, ?)
      ON DUPLICATE KEY UPDATE slug = knowledge_articles.slug`, [slug, article.language]);
    const [[current]] = await connection.execute('SELECT id, language FROM knowledge_articles WHERE slug = ? FOR UPDATE', [slug]);
    if (current.language !== article.language) throw new ApiError(409, 'Choose a new slug for a different language');
    const [[latest]] = await connection.execute('SELECT COALESCE(MAX(version), 0) + 1 AS version FROM knowledge_article_versions WHERE article_id = ?', [current.id]);
    await connection.execute('INSERT INTO knowledge_article_versions (article_id, version, title, body) VALUES (?, ?, ?, ?)',
      [current.id, latest.version, article.title, article.body]);
    if (article.publish) await connection.execute('UPDATE knowledge_articles SET published_version = ? WHERE id = ?', [latest.version, current.id]);
    await audit.record(req, { action: article.publish ? 'support.article_published' : 'support.article_drafted', resource: 'knowledge_article', resourceId: slug }, connection);
  });
  res.json({ success: true });
});
router.get('/ai-usage', authenticate, authorize('support.ai_usage'), async (req, res) => {
  const [runs] = await db.execute(`SELECT model, status, COUNT(*) AS runs, SUM(input_tokens) AS input_tokens,
    SUM(output_tokens) AS output_tokens, ROUND(AVG(duration_ms)) AS avg_duration_ms
    FROM ai_support_runs WHERE created_at >= UTC_TIMESTAMP() - INTERVAL 30 DAY GROUP BY model, status ORDER BY model, status`);
  res.json({ success: true, runs });
});

module.exports = router;
