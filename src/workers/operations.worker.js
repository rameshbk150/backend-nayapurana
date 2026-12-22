import pool from "../config/db.js";
import { processCarrierReceipts } from "../modules/delivery/carrier-webhook.js";
import { processCarrierJobs, reconcileCarrierShipments } from "../modules/delivery/carrier-jobs.js";
import { shiprocketConfigured } from "../modules/delivery/shiprocket.provider.js";
import { transaction } from "../shared/operations.js";

async function publishEvents(io) {
  await transaction(async (connection) => {
    const [events] = await connection.execute(`SELECT CAST(id AS CHAR) AS id, user_id, event_name, resource_id FROM outbox_events
      WHERE published_at IS NULL ORDER BY outbox_events.id LIMIT 80 FOR UPDATE SKIP LOCKED`);
    if (!events.length) return;
    for (const event of events) {
      io.to(`user:${event.user_id}`).emit(event.event_name, { id: event.resource_id });
    }
    await connection.query("UPDATE outbox_events SET published_at = UTC_TIMESTAMP() WHERE id IN (?)", [events.map(({ id }) => id)]);
  });
}

export async function cleanOperations() {
  await pool.execute("DELETE FROM checkout_quotes WHERE expires_at < UTC_TIMESTAMP() - INTERVAL 1 DAY LIMIT 1000");
  await pool.execute("DELETE FROM outbox_events WHERE published_at < UTC_TIMESTAMP() - INTERVAL 7 DAY LIMIT 1000");
  await pool.execute("DELETE FROM carrier_webhook_receipts WHERE received_at < UTC_TIMESTAMP() - INTERVAL 30 DAY LIMIT 1000");
  await pool.execute("DELETE FROM delivery_location_latest WHERE received_at < UTC_TIMESTAMP() - INTERVAL 1 HOUR LIMIT 1000");
  await pool.execute(`UPDATE ai_support_runs SET status = 'failed' WHERE status = 'running'
    AND created_at < UTC_TIMESTAMP() - INTERVAL 2 MINUTE LIMIT 1000`);
}

export function startOperations(io, runJobs = true) {
  let running = Promise.resolve();
  let busy = false;
  let nextCleanup = 0;
  let lastError;
  const tick = () => {
    if (busy) return;
    busy = true;
    running = (async () => {
      if (io) await publishEvents(io);
      if (!runJobs) return;
      await processCarrierReceipts();
      if (Date.now() >= nextCleanup) {
        await cleanOperations();
        nextCleanup = Date.now() + 5 * 60_000;
      }
      lastError = null;
    })().catch((error) => {
      const reason = error.code || error.name;
      if (reason !== lastError) console.error("Marketplace background operations:", reason);
      lastError = reason;
    }).finally(() => { busy = false; });
  };
  const timer = setInterval(tick, io ? 1000 : 5000);
  let carrierBusy = false;
  let carrierRunning = Promise.resolve();
  let nextReconcile = 0;
  const carrierTimer = runJobs && shiprocketConfigured ? setInterval(() => {
    if (carrierBusy) return;
    carrierBusy = true;
    carrierRunning = (async () => {
      await processCarrierJobs();
      if (Date.now() >= nextReconcile) {
        nextReconcile = Date.now() + 60_000;
        await reconcileCarrierShipments();
      }
    })().catch((error) => console.error("Carrier background operations:", error.code || error.name))
      .finally(() => { carrierBusy = false; });
  }, 5000) : null;
  return async () => {
    clearInterval(timer);
    if (carrierTimer) clearInterval(carrierTimer);
    await Promise.all([running, carrierRunning]);
  };
}
