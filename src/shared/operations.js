import { z } from "zod";
import ApiError from "../utils/ApiError.js";
import transactions from "../admin/utils/transaction.js";
import pool from "../config/db.js";

export const numericId = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().max(4294967295));
export const uuid = z.uuid().transform((value) => value.toLowerCase());

export function parse(schema, value, message) {
  const result = schema.safeParse(value);
  if (!result.success) throw new ApiError(400, message ?? result.error.issues[0].message);
  return result.data;
}

export function pageCursor(value) {
  return value === undefined ? null : parse(numericId, value, "Invalid page cursor.");
}

export const transaction = (work) => transactions.withTransaction(pool, work);

export async function notify(connection, userId, event, resourceId) {
  await connection.execute("INSERT INTO outbox_events (user_id, event_name, resource_id) VALUES (?, ?, ?)",
    [userId, event, String(resourceId)]);
}
