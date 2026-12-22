import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import env from "../config/env.js";

export const generateAccessToken = (userId, sessionId) => {
  return jwt.sign(
    {
      sid: sessionId,
      type: "access",
    },
    env.JWT_SECRET,
    {
      algorithm: "HS256",
      subject: String(userId),
      expiresIn: "15m",
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
    }
  );
};

export const verifyAccessToken = (token) => {
  return jwt.verify(token, env.JWT_SECRET, {
    algorithms: ["HS256"],
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
  });
};

const emailVerificationAudience = env.JWT_AUDIENCE + ":email-verification";

export const generateEmailVerificationToken = (user) => {
  return jwt.sign({ email: user.email }, env.JWT_SECRET, {
    algorithm: "HS256",
    subject: String(user.id),
    expiresIn: "1h",
    issuer: env.JWT_ISSUER,
    audience: emailVerificationAudience,
  });
};

export const verifyEmailVerificationToken = (token) => {
  return jwt.verify(token, env.JWT_SECRET, {
    algorithms: ["HS256"],
    issuer: env.JWT_ISSUER,
    audience: emailVerificationAudience,
  });
};

export const generateRefreshToken = () => {
  return crypto.randomBytes(64).toString("hex");
};

export const hashToken = (token) => {
  return crypto
    .createHash("sha256")
    .update(token)
    .digest("hex");
};

export const generateSessionId = () => {
  return crypto.randomUUID();
};