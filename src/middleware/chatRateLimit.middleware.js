import rateLimit from "express-rate-limit";

export const sendMessageLimiter = rateLimit({
  windowMs: 60 * 1000,

  limit: 60,

  keyGenerator: req =>
    `chat-user:${req.user.id}`,

  standardHeaders: true,
  legacyHeaders: false,

  message: {
    success: false,
    message: "Too many messages. Please try again."
  }
});

export const conversationLimiter = rateLimit({
  windowMs: 60 * 1000,

  limit: 20,

  keyGenerator: req =>
    `conversation-user:${req.user.id}`,

  standardHeaders: true,
  legacyHeaders: false,

  message: {
    success: false,
    message: "Too many conversation requests."
  }
});

export const socketTicketLimiter = rateLimit({
  windowMs: 60 * 1000,

  limit: 20,

  keyGenerator: req =>
    `socket-user:${req.user.id}`,

  standardHeaders: true,
  legacyHeaders: false
});