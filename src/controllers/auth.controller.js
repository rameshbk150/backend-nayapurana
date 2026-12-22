import {
  registerUser,
  loginUser,
  refreshSession,
} from "../services/auth.service.js";

import {
  findSessionByToken,
  revokeSession,
  revokeAllSessions,
} from "../models/session.model.js";

import {
  setAuthCookies,
  clearAuthCookies,
} from "../utils/cookies.js";

import { hashToken } from "../utils/tokens.js";
import {
  sendEmailVerification,
  confirmEmailVerification,
} from "../services/email-verification.service.js";

// REGISTER
export const register = async (req, res, next) => {
  try {
    const user = await registerUser(req.validatedBody);

    return res.status(201).json({
      success: true,
      message: "Account created successfully. You can now log in.",
      user,
    });
  } catch (error) {
    next(error);
  }
};

// LOGIN
export const login = async (req, res, next) => {
  try {
    const result = await loginUser(req.validatedBody);

    setAuthCookies(
      res,
      result.accessToken,
      result.refreshToken,
      result.rememberMe,
      result.expiresAt
    );

    return res.status(200).json({
      success: true,
      message: "Login successful.",
      user: result.user,
    });
  } catch (error) {
    next(error);
  }
};

// REFRESH
export const refresh = async (req, res, next) => {
  try {
    const result = await refreshSession(
      req.cookies.refresh_token
    );

    setAuthCookies(
      res,
      result.accessToken,
      result.refreshToken,
      result.rememberMe,
      result.expiresAt
    );

    return res.status(200).json({
      success: true,
      message: "Session refreshed.",
      user: result.user,
    });
  } catch (error) {
    next(error);
  }
};

// GET PROFILE
export const getMe = async (req, res) => {
  return res.status(200).json({
    success: true,
    user: req.user,
  });
};

export const requestEmailVerification = async (req, res) => {
  const { id, email_verified_at } = req.user;
  if (email_verified_at) {
    return res.json({
      success: true,
      message: "Your email address is already verified.",
      user: { id, email_verified_at },
    });
  }

  await sendEmailVerification(req.user);
  return res.json({ success: true, message: "Verification email sent." });
};

export const verifyEmail = async (req, res) => {
  await confirmEmailVerification(req.validatedBody.token);
  return res.json({ success: true, message: "Your email address has been verified." });
};

// LOGOUT
export const logout = async (req, res, next) => {
  try {
    const refreshToken = req.cookies.refresh_token;

    if (refreshToken) {
      const session = await findSessionByToken(
        hashToken(refreshToken)
      );

      if (session) {
        await revokeSession(session.id);
      }
    }

    clearAuthCookies(res);

    return res.status(200).json({
      success: true,
      message: "Logged out successfully.",
    });
  } catch (error) {
    next(error);
  }
};

// LOGOUT FROM ALL DEVICES
export const logoutAll = async (req, res, next) => {
  try {
    await revokeAllSessions(req.user.id);

    clearAuthCookies(res);

    return res.status(200).json({
      success: true,
      message: "Logged out from all devices.",
    });
  } catch (error) {
    next(error);
  }
};