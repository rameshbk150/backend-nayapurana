import { Server } from "socket.io";

import { allowFrontendCors, isTrustedFrontendOrigin } from "./frontend-origin.js";

import {
  socketAuthenticate
} from "../middleware/socketAuth.middleware.js";

import {
  registerChatSocket
} from "../sockets/chat.socket.js";

let io;

export function initializeSocket(httpServer) {
  io = new Server(httpServer, {
    cors: {
      origin: allowFrontendCors,
      credentials: true,
      methods: ["GET", "POST"]
    },

    allowRequest(req, callback) {
      const { origin, upgrade } = req.headers;
      // Same-origin polling GETs can omit Origin. Socket authentication still requires a ticket.
      callback(null, isTrustedFrontendOrigin(origin) || (origin === undefined && upgrade === undefined));
    },

    maxHttpBufferSize: 16384,

    pingInterval: 25000,
    pingTimeout: 20000
  });

  io.use(socketAuthenticate);

  registerChatSocket(io);

  return io;
}

export function notifyChatUsers(userIds) {
  if (!io) return;

  const rooms = [
    ...new Set(
      userIds.map(id => `user:${id}`)
    )
  ];

  // Only send a notification, not private
  // message content or conversation details.
  io.to(rooms).emit("chat:updated");
}
