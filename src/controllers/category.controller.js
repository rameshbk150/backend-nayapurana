import {
  getAllCategories,
  getCategoryById,
} from "../models/category.model.js";

export const getCategories = async (req, res, next) => {
  try {
    const categories = await getAllCategories();

    res.json({
      success: true,
      categories,
    });
  } catch (error) {
    next(error);
  }
};

export const getCategory = async (req, res, next) => {
  try {
    const category = await getCategoryById(req.params.id);

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Category not found.",
      });
    }

    res.json({
      success: true,
      category,
    });
  } catch (error) {
    next(error);
  }
};