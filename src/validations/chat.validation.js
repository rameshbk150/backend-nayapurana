import { z } from "zod";

export const startConversationSchema = z.object({
  product_id: z.number().int().positive().max(4294967295),
}).strict();

export const sendMessageSchema = z.object({
  message: z.string()
    .trim()
    .min(1, "Message cannot be empty.")
    .max(2000, "Message is too long."),

  client_message_id: z.string().uuid(),
}).strict();

export const messageIdSchema = z.string()
  .regex(/^[1-9][0-9]{0,19}$/)
  .refine(
    value => BigInt(value) <= 18446744073709551615n,
    "Invalid message ID."
  );

export const conversationIdSchema = messageIdSchema;

export const readMessageSchema = z.object({
  message_id: messageIdSchema,
}).strict();

export const messageQuerySchema = z.object({
  before: messageIdSchema.optional(),

  limit: z.coerce.number()
    .int()
    .min(1)
    .max(100)
    .default(50),
}).strict();