import { findActiveSession } from "../models/session.model.js";
import { findUserById } from "../models/user.model.js";
import ApiError from "../utils/ApiError.js";
import { verifyAccessToken } from "../utils/tokens.js";

export const requireAuth = async (req, res, next) => {
  const token = req.cookies.access_token;
  if (!token) {
    throw new ApiError(401, "Authentication required.");
  }

  let claims;
  try {
    claims = verifyAccessToken(token);
  } catch {
    throw new ApiError(401, "Invalid or expired session.");
  }

  if (typeof claims?.sub !== "string" || typeof claims.sid !== "string") {
    throw new ApiError(401, "Invalid or expired session.");
  }

  const session = await findActiveSession(claims.sid, claims.sub);
  if (!session) {
    throw new ApiError(401, "Invalid or expired session.");
  }

  const user = await findUserById(session.user_id);
  if (user?.status !== "active") {
    throw new ApiError(401, "Session unavailable.");
  }

  req.user = user;
  next();
};
