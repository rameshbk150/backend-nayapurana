import pool from "../config/db.js";
import ApiError from "../utils/ApiError.js";

export const requireSeller = async (req, res, next) => {
  try {
    if (!req.user || req.user.role !== "seller") {
      throw new ApiError(403, "Seller access required.");
    }

    const [rows] = await pool.execute(
      `SELECT id, user_id, seller_status,
              verification_status
       FROM seller_profiles
       WHERE user_id = ?
       LIMIT 1`,
      [req.user.id]
    );

    const seller = rows[0];

    if (!seller) {
      throw new ApiError(403, "Seller profile not found.");
    }

    if (seller.seller_status !== "active") {
      throw new ApiError(403, "Seller account is unavailable.");
    }

    req.seller = seller;

    next();

  } catch (error) {
    next(error);
  }
};

export const requireVerifiedSeller = (req, res, next) => {
  if (req.seller.verification_status !== "verified") {
    throw new ApiError(403, "Seller verification is required to publish listings.");
  }

  next();
};
