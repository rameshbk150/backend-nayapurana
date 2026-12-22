import {
  getSellerProfile,
  updateSellerProfile,
  getSellerStats,
} from "../models/seller.model.js";

import ApiError from "../utils/ApiError.js";

export const getProfile = async (req, res, next) => {
  try {
    const seller = await getSellerProfile(req.user.id);

    if (!seller) {
      throw new ApiError(404, "Seller profile not found.");
    }

    res.json({
      success: true,
      seller,
    });
  } catch (error) {
    next(error);
  }
};

export const updateProfile = async (req, res, next) => {
  try {
    const current = await getSellerProfile(req.user.id);

    if (!current || current.seller_status !== "active") {
      throw new ApiError(403, "Seller account unavailable.");
    }

    const seller = await updateSellerProfile(
      req.user.id,
      req.validatedBody
    );

    res.json({
      success: true,
      message: "Seller profile updated.",
      seller,
    });
  } catch (error) {
    next(error);
  }
};

export const getDashboard = async (req, res, next) => {
  try {
    const seller = await getSellerProfile(req.user.id);

    if (!seller) {
      throw new ApiError(404, "Seller profile not found.");
    }

    const stats = await getSellerStats(seller.id);

    res.json({
      success: true,
      seller,
      stats,
    });
  } catch (error) {
    next(error);
  }
};