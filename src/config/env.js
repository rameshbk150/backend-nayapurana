import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

dotenv.config({
  path: fileURLToPath(new URL("../../.env", import.meta.url)),
  quiet: true,
});

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DB_HOST: z.string().min(1).default("localhost"),
  DB_PORT: z.coerce.number().int().min(1).max(65535).default(3306),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string().default(""),
  DB_NAME: z.string().min(1),
  FRONTEND_URL: z.url({ protocol: /^https?$/ }).default("http://localhost:3000"),
  JWT_SECRET: z.string().min(32),
  JWT_ISSUER: z.string().min(1),
  JWT_AUDIENCE: z.string().min(1),
  ADMIN_FRONTEND_ORIGIN: z.string().default(""),
  MFA_ENCRYPTION_KEY: z.string().default(""),
  COOKIE_SECURE: z.enum(["true", "false"]).default("false"),
  COOKIE_SAME_SITE: z.enum(["lax", "strict", "none"]).default("lax"),
  MANUAL_DELIVERY_PINCODES: z.string().default(""),
  MANUAL_DELIVERY_FEE_PAISE: z.string().regex(/^\d{1,10}$/).default("0"),
  CARRIER_WEBHOOK_TOKEN: z.string().default(""),
  SHIPROCKET_EMAIL: z.string().default(""),
  SHIPROCKET_PASSWORD: z.string().default(""),
  MARKETPLACE_JOBS_IN_API: z.enum(["true", "false"]).default("true"),
  OPENAI_API_KEY: z.string().default(""),
  OPENAI_SUPPORT_MODEL: z.string().default(""),
  PRODUCT_IMAGE_DIR: z.string().trim().default(""),
  SMTP_HOST: z.string().trim().default(""),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_USER: z.string().default(""),
  SMTP_PASS: z.string().default(""),
  MAIL_FROM: z.union([z.literal(""), z.email()]).default(""),
});

const result = envSchema.safeParse(process.env);
if (!result.success) {
  const fields = result.error.issues.map((issue) => issue.path.join("."));
  throw new Error(`Invalid or missing environment settings: ${fields.join(", ")}`);
}

export default result.data;
