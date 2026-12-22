import express from "express";
import { z } from "zod";
import pool from "../../config/db.js";
import { requireAuth } from "../../middleware/auth.middleware.js";
import { authorize } from "../../middleware/role.middleware.js";
import { validate } from "../../middleware/validate.middleware.js";
import { numericId, pageCursor, parse } from "../../shared/operations.js";
import { streamSupport } from "./ai-support.js";
import { createTicket, getTicket, listKnowledge, listTickets, ownedConversation, readKnowledge, readMessages } from "./support.service.js";

const router = express.Router();
const text = z.string().trim().min(1).max(3000);
router.get("/knowledge", async (req, res) => {
  const query = parse(z.string().trim().max(100).default(""), req.query.q);
  res.json({ success: true, articles: await listKnowledge(query) });
});
router.get("/knowledge/:slug", async (req, res) => {
  const slug = parse(z.string().regex(/^[a-z0-9][a-z0-9-]{0,99}$/), req.params.slug);
  res.json({ success: true, article: await readKnowledge(slug) });
});

router.use(requireAuth, authorize("customer", "seller"));
router.use((req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
router.get("/conversations", async (req, res) => {
  const [conversations] = await pool.execute(`SELECT c.id, c.mode, c.created_at, t.id AS ticket_id FROM support_conversations c
    LEFT JOIN support_tickets t ON t.conversation_id = c.id WHERE c.user_id = ? ORDER BY c.id DESC LIMIT 25`, [req.user.id]);
  res.json({ success: true, conversations });
});
router.post("/conversations", async (req, res) => {
  const [result] = await pool.execute("INSERT INTO support_conversations (user_id) VALUES (?)", [req.user.id]);
  res.status(201).json({ success: true, conversationId: result.insertId });
});
router.get("/conversations/:id", async (req, res) => {
  const conversation = await ownedConversation(req.user.id, parse(numericId, req.params.id));
  res.json({ success: true, conversation: { id: conversation.id, mode: conversation.mode, messages: await readMessages(conversation.id) } });
});
router.post("/conversations/:id/messages/stream", validate(z.strictObject({ message: text })), async (req, res) => {
  await streamSupport(req, res, parse(numericId, req.params.id), req.validatedBody.message);
});
router.post("/tickets", validate(z.strictObject({
  conversationId: z.number().int().min(1).max(4294967295), orderId: z.number().int().min(1).max(4294967295).optional(),
  subject: z.string().trim().min(3).max(160), summary: text,
})), async (req, res) => {
  const ticket = await createTicket(req.user.id, req.validatedBody);
  res.status(ticket.created ? 201 : 200).json({ success: true, ticketId: ticket.id });
});
router.get("/tickets", async (req, res) => res.json({ success: true, ...await listTickets(req.user.id, pageCursor(req.query.before)) }));
router.get("/tickets/:id", async (req, res) => {
  const ticket = await getTicket(req.user.id, parse(numericId, req.params.id));
  res.json({ success: true, ticket });
});

export default router;
