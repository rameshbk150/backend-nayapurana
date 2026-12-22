import {
  getBuyerProfile,
  updateBuyerProfile,
  getBuyerStats,
} from "../models/buyer.model.js";

import ApiError from "../utils/ApiError.js";

export const getProfile = async (req, res, next) => {
  try {
    const buyer = await getBuyerProfile(req.user.id);

    if (!buyer) {
      throw new ApiError(404, "Buyer profile not found.");
    }

    res.json({
      success: true,
      buyer,
    });
  } catch (error) {
    next(error);
  }
};

export const updateProfile = async (req, res, next) => {
  try {
    const buyer = await updateBuyerProfile(
      req.user.id,
      req.validatedBody.preferred_location
    );

    if (!buyer) {
      throw new ApiError(404, "Buyer profile not found.");
    }

    res.json({
      success: true,
      message: "Buyer profile updated.",
      buyer,
    });
  } catch (error) {
    next(error);
  }
};

export const getDashboard = async (req, res, next) => {
  try {
    const stats = await getBuyerStats(req.user.id);

    res.json({
      success: true,
      stats,
    });
  } catch (error) {
    next(error);
  }
};