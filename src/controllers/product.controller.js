import {
  createProduct as createProductRecord,
  deleteProduct,
  getCheckoutProducts,
  getProductById,
  getProducts,
  PRODUCT_PAGE_SIZE,
  getSellerProducts,
  publishProduct as publishProductRecord,
  updateProduct as updateProductRecord,
} from "../models/product.model.js";
import ApiError from "../utils/ApiError.js";
import { isCheckoutAvailable } from "../utils/checkout-eligibility.js";
import { checkoutProductsSchema } from "../order.validation.js";
import { discardProductImages, saveProductImages } from "../services/product-images.service.js";
import { getCategoryById } from "../models/category.model.js";

async function ensureActiveCategory(categoryId) {
  if (!(await getCategoryById(categoryId))) {
    throw new ApiError(400, "Select an active listing category.");
  }
}

export const getAll = async (req, res, next) => {
  try {
    const { before, sort } = req.query;
    const latest = !sort || sort === "latest";
    if (before !== undefined && (!latest || typeof before !== "string" || !/^[1-9]\d{0,9}$/.test(before) || Number(before) > 4294967295)) {
      throw new ApiError(400, "Invalid product page cursor.");
    }

    const products = await getProducts(req.query, latest ? PRODUCT_PAGE_SIZE + 1 : PRODUCT_PAGE_SIZE);
    const page = products.slice(0, PRODUCT_PAGE_SIZE);
    res.json({
      success: true,
      products: page.map((product) => ({ ...product, checkout_available: isCheckoutAvailable(product) })),
      nextCursor: products.length > PRODUCT_PAGE_SIZE ? page.at(-1).id : null,
    });
  } catch (error) {
    next(error);
  }
};

export const getOne = async (req, res, next) => {
  try {
    const product = await getProductById(req.params.id);
    if (!product) {
      throw new ApiError(404, "Product not found.");
    }

    res.json({ success: true, product: { ...product, checkout_available: isCheckoutAvailable(product) } });
  } catch (error) {
    next(error);
  }
};

export async function getCheckoutQuote(req, res) {
  const { ids } = req.query;
  if (typeof ids !== "string" || !/^[1-9]\d{0,9}(?:,[1-9]\d{0,9})*$/.test(ids)) {
    throw new ApiError(400, "Invalid cart items.");
  }
  const result = checkoutProductsSchema.safeParse(ids.split(",").map(Number));
  if (!result.success) throw new ApiError(400, "Invalid cart items.");

  const products = await getCheckoutProducts(result.data);
  res.json({
    success: true,
    products: products.map(({ id, name, price, stock, image, seller_user_id }) => ({
      id, name, price, stock, image, seller_user_id,
    })),
  });
}

export const getMine = async (req, res, next) => {
  try {
    const products = await getSellerProducts(req.seller.id);
    res.json({ success: true, products });
  } catch (error) {
    next(error);
  }
};

async function saveProductWithPhotos(files, writeProduct) {
  const images = await saveProductImages(files);
  try {
    return await writeProduct(images);
  } catch (error) {
    await discardProductImages(images);
    throw error;
  }
}

export const create = async (req, res, next) => {
  try {
    const data = req.validatedBody;
    if (data.publish) {
      throw new ApiError(409, "Save the listing as a draft for admin approval before publishing.");
    }
    await ensureActiveCategory(data.category_id);
    const product = await saveProductWithPhotos(req.files, async (images) => {
      const draft = await createProductRecord(req.seller.id, data, images);
      if (!draft) throw new ApiError(409, "The seller account or category changed. Check your listing and try again.");
      return draft;
    });
    res.status(201).json({
      success: true,
      message: "Draft saved for admin review.",
      product,
    });
  } catch (error) {
    next(error);
  }
};

export const update = async (req, res, next) => {
  try {
    await ensureActiveCategory(req.validatedBody.category_id);
    await saveProductWithPhotos(req.files, async (images) => {
      const updated = await updateProductRecord(req.params.id, req.seller.id, req.validatedBody, images);
      if (!updated) throw new ApiError(404, "Product not found.");
    });

    res.json({ success: true, message: "Product updated successfully." });
  } catch (error) {
    next(error);
  }
};

export const publish = async (req, res, next) => {
  try {
    const published = await publishProductRecord(
      req.params.id,
      req.seller.id
    );
    if (!published) {
      throw new ApiError(404, "Product could not be published.");
    }

    res.json({ success: true, message: "Product published successfully." });
  } catch (error) {
    next(error);
  }
};

export const remove = async (req, res, next) => {
  try {
    const deleted = await deleteProduct(req.params.id, req.seller.id);
    if (!deleted) {
      throw new ApiError(404, "Product not found.");
    }

    res.json({ success: true, message: "Product removed successfully." });
  } catch (error) {
    next(error);
  }
};
