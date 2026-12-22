import argon2 from "argon2";

import {
  createUser,
  findUserByEmail,
  findUserById,
  updateLastLogin,
} from "../models/user.model.js";

import {
  createSession,
  findSessionByToken,
  rotateSessionToken,
  revokeSession,
} from "../models/session.model.js";

import {
  generateAccessToken,
  generateRefreshToken,
  generateSessionId,
  hashToken,
} from "../utils/tokens.js";

import ApiError from "../utils/ApiError.js";

const passwordOptions = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

const dummyHash = await argon2.hash(
  "unused-dummy-password",
  passwordOptions
);

// REGISTER
export const registerUser = async (data) => {
  const existingUser = await findUserByEmail(data.email);

  if (existingUser) {
    throw new ApiError(
      409,
      "Unable to register with this email."
    );
  }

  const hashedPassword = await argon2.hash(
    data.password,
    passwordOptions
  );

  try {
    return await createUser({
      ...data,
      password: hashedPassword,
    });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      throw new ApiError(
        409,
        "Unable to register with this email."
      );
    }

    throw error;
  }
};

// LOGIN
export const loginUser = async ({
  email,
  password,
  rememberMe,
}) => {
  const user = await findUserByEmail(email);

  const validPassword = await argon2.verify(
    user?.password || dummyHash,
    password
  );

  if (!user || !validPassword || user.status !== "active") {
    throw new ApiError(
      401,
      "Invalid email or password."
    );
  }

  const sessionId = generateSessionId();
  const refreshToken = generateRefreshToken();

  const duration = rememberMe
    ? 30 * 24 * 60 * 60 * 1000
    : 24 * 60 * 60 * 1000;

  const expiresAt = new Date(
    Date.now() + duration
  );

  await createSession({
    id: sessionId,
    userId: user.id,
    tokenHash: hashToken(refreshToken),
    rememberMe,
    expiresAt,
  });

  await updateLastLogin(user.id);

  const accessToken = generateAccessToken(
    user.id,
    sessionId
  );

  return {
    accessToken,
    refreshToken,
    rememberMe,
    expiresAt,

    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
    },
  };
};

// REFRESH SESSION
export const refreshSession = async (refreshToken) => {
  if (!refreshToken) {
    throw new ApiError(401, "Session expired.");
  }

  const oldHash = hashToken(refreshToken);

  const session = await findSessionByToken(oldHash);

  if (!session) {
    throw new ApiError(401, "Invalid or expired session.");
  }

  const user = await findUserById(session.user_id);

  if (!user || user.status !== "active") {
    await revokeSession(session.id);

    throw new ApiError(401, "Session unavailable.");
  }

  const newRefreshToken = generateRefreshToken();

  const rotated = await rotateSessionToken(
    session.id,
    oldHash,
    hashToken(newRefreshToken)
  );

  if (!rotated) {
    throw new ApiError(401, "Session expired.");
  }

  return {
    accessToken: generateAccessToken(
      user.id,
      session.id
    ),

    refreshToken: newRefreshToken,

    rememberMe: Boolean(session.remember_me),

    expiresAt: session.expires_at,

    user,
  };
};