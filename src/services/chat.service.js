import crypto from "node:crypto";

const socketTickets = new Map();

export function createSocketTicket(userId) {
  // Remove expired tickets.
  for (const [key, ticket] of socketTickets) {
    if (ticket.expiresAt <= Date.now()) {
      socketTickets.delete(key);
    }
  }

  if (socketTickets.size >= 10000) {
    throw new Error("Socket ticket capacity exceeded.");
  }

  const token = crypto
    .randomBytes(32)
    .toString("hex");

  socketTickets.set(token, {
    userId: String(userId),
    expiresAt: Date.now() + 30000
  });

  return token;
}

export function consumeSocketTicket(token) {
  if (
    typeof token !== "string" ||
    !/^[a-f0-9]{64}$/.test(token)
  ) {
    return null;
  }

  const ticket = socketTickets.get(token);

  socketTickets.delete(token);

  if (!ticket || ticket.expiresAt <= Date.now()) {
    return null;
  }

  return ticket;
}