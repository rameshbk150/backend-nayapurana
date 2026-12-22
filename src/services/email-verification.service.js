import nodemailer from "nodemailer";
import env from "../config/env.js";
import { markEmailVerified } from "../models/user.model.js";
import ApiError from "../utils/ApiError.js";
import {
  generateEmailVerificationToken,
  verifyEmailVerificationToken,
} from "../utils/tokens.js";

let transporter;

export async function sendEmailVerification(user) {
  if (!env.SMTP_HOST || !env.MAIL_FROM || Boolean(env.SMTP_USER) !== Boolean(env.SMTP_PASS)) {
    throw Object.assign(new ApiError(503, "Email delivery is not configured."), {
      code: "SMTP_CONFIG",
      publicCode: "EMAIL_DELIVERY_NOT_CONFIGURED",
    });
  }

  transporter ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    requireTLS: true,
    tls: { rejectUnauthorized: true },
    connectionTimeout: 10000,
    socketTimeout: 15000,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
  });

  const link = new URL("/verify-email", env.FRONTEND_URL);
  link.hash = new URLSearchParams({ token: generateEmailVerificationToken(user) }).toString();

  try {
    await transporter.sendMail({
      from: { name: "NayaPurana", address: env.MAIL_FROM },
      to: user.email,
      subject: "Verify your NayaPurana email address",
      text: "Open this link to verify your NayaPurana email address:\n\n" + link.href +
        "\n\nThis link expires in one hour.",
      html: '<p><a href="' + link.href + '">Verify your NayaPurana email address</a></p>' +
        "<p>This link expires in one hour.</p>",
    });
  } catch (error) {
    throw Object.assign(new ApiError(503, "Could not send the verification email."), { code: error.code });
  }
}

export async function confirmEmailVerification(token) {
  const invalidLink = "This verification link is invalid or expired. Request a new link from My Account.";
  let claims;
  try {
    claims = verifyEmailVerificationToken(token);
  } catch {
    throw new ApiError(400, invalidLink);
  }

  if (typeof claims?.sub !== "string" || typeof claims.email !== "string") {
    throw new ApiError(400, invalidLink);
  }

  if (!await markEmailVerified(claims.sub, claims.email)) {
    throw new ApiError(400, invalidLink);
  }
}
