import { createServer } from "node:http";

import app from "./app.js";
import env from "./config/env.js";
import pool, { connectDB } from "./config/db.js";
import { initializeSocket } from "./config/socket.js";
import { startOperations } from "./workers/operations.worker.js";

const startServer = async () => {
  try {
    await connectDB();

    const httpServer = createServer(app);
    const io = initializeSocket(httpServer);
    const stopOperations = startOperations(io, env.MARKETPLACE_JOBS_IN_API === "true");

    httpServer.listen(env.PORT, () => {
      console.log("NayaPurana API running");
      console.log(`Port: ${env.PORT}`);
      console.log("MySQL connected");
      console.log("Socket.IO initialized");
    });

    let shuttingDown = false;
    const shutdown = async () => {
      if (shuttingDown) return;
      shuttingDown = true;

      try {
        await stopOperations();
        await io.close();
        await pool.end();
      } catch (error) {
        console.error("Server shutdown failed:", error.message);
        process.exitCode = 1;
      }
    };

    process.on("SIGTERM", shutdown);
    process.on("SIGINT", shutdown);
  } catch (error) {
    console.error("Server startup failed:", error.message);

    process.exit(1);
  }
};

startServer();
