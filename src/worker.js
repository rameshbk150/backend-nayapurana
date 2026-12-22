import pool from "./config/db.js";
import { startOperations } from "./workers/operations.worker.js";

const stop = startOperations();
let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  try {
    await stop();
    await pool.end();
  } catch (error) {
    console.error("Worker shutdown failed:", error.message);
    process.exitCode = 1;
  }
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
