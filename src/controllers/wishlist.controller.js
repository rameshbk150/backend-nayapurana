import * as Wishlist from "../models/wishlist.model.js";
import { getProductById } from "../models/product.model.js";
import ApiError from "../utils/ApiError.js";

export const getAll = async (req, res, next) => {
  try {
    const wishlist = await Wishlist.getWishlist(req.user.id);

    res.json({
      success: true,
      wishlist,
    });
  } catch (error) {
    next(error);
  }
};

export const add = async (req, res, next) => {
  try {
    const productId = req.validatedBody.product_id;

    const product = await getProductById(productId);

    if (!product) {
      throw new ApiError(404, "Product not available.");
    }

    await Wishlist.addWishlist(req.user.id, productId);

    res.json({
      success: true,
      message: "Product saved to wishlist.",
    });
  } catch (error) {
    next(error);
  }
};

export const remove = async (req, res, next) => {
  try {
    await Wishlist.removeWishlist(
      req.user.id,
      req.params.productId
    );

    res.json({
      success: true,
      message: "Product removed from wishlist.",
    });
  } catch (error) {
    next(error);
  }
};