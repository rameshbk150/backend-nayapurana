export function registerChatSocket(io) {
  io.on("connection", (socket) => {
    socket.join(`user:${socket.data.userId}`);
  });
}
