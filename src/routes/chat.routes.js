import express from "express";

import * as Chat
  from "../controllers/chat.controller.js";

import { requireAuth } from "../middleware/auth.middleware.js";

import {
  authorize
} from "../middleware/role.middleware.js";

import {
  validate
} from "../middleware/validate.middleware.js";

import {
  startConversationSchema,
  sendMessageSchema,
  readMessageSchema
} from "../validations/chat.validation.js";

import {
  conversationLimiter,
  sendMessageLimiter,
  socketTicketLimiter
} from "../middleware/chatRateLimit.middleware.js";

const router = express.Router();

router.use(requireAuth);

router.use(authorize("customer", "seller"));

router.use((req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

router.post(
  "/socket-ticket",
  socketTicketLimiter,
  Chat.getSocketTicket
);

router.get(
  "/unread-count",
  Chat.getUnreadCount
);

router.get(
  "/conversations",
  Chat.getConversations
);

router.post(
  "/conversations",
  conversationLimiter,
  validate(startConversationSchema),
  Chat.startConversation
);

router.get(
  "/conversations/:id",
  Chat.getConversation
);

router.get(
  "/conversations/:id/messages",
  Chat.getMessages
);

router.post(
  "/conversations/:id/messages",
  sendMessageLimiter,
  validate(sendMessageSchema),
  Chat.sendMessage
);

router.patch(
  "/conversations/:id/read",
  validate(readMessageSchema),
  Chat.markAsRead
);

export default router;
