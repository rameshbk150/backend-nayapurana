import {
  getProfileService,
  updateProfileService
} from "../services/user.service.js";

// GET PROFILE
export const getProfile = async (req, res, next) => {
  try {
    const user = await getProfileService(req.user.id);

    return res.status(200).json({
      success: true,
      message: "Profile fetched successfully.",
      user
    });
  } catch (error) {
    next(error);
  }
};

// UPDATE PROFILE
export const updateProfile = async (req, res, next) => {
  try {
    const user = await updateProfileService(
      req.user.id,
      req.validatedBody
    );

    return res.status(200).json({
      success: true,
      message: "Profile updated successfully.",
      user
    });
  } catch (error) {
    next(error);
  }
};