import pool from "../config/db.js";

import {
  consumeSocketTicket
} from "../services/chat.service.js";

export async function socketAuthenticate(
  socket,
  next
) {
  try {
    const ticket = consumeSocketTicket(
      socket.handshake.auth?.ticket
    );

    if (!ticket) {
      return next(
        new Error("Unauthorized socket connection.")
      );
    }

    const [rows] = await pool.execute(
      `SELECT id, role, status

       FROM users

       WHERE id = ?
         AND status = 'active'
         AND role IN ('customer', 'seller')

       LIMIT 1`,

      [ticket.userId]
    );

    if (!rows.length) {
      return next(
        new Error("Account unavailable.")
      );
    }

    socket.data.userId = String(rows[0].id);

    next();

  } catch {
    next(new Error("Authentication failed."));
  }
}