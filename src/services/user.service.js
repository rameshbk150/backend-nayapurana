import {
  findUserById,
  updateUserProfile
} from "../models/user.model.js";

import ApiError from "../utils/ApiError.js";

export const getProfileService = async (userId) => {
  const user = await findUserById(userId);

  if (!user || user.status !== "active") {
    throw new ApiError(401, "Account unavailable.");
  }

  return user;
};

export const updateProfileService = async (userId, data) => {
  const user = await updateUserProfile(userId, data);

  if (!user) {
    throw new ApiError(401, "Account unavailable.");
  }

  return user;
};