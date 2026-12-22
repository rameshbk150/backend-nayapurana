import multer from "multer";
import ApiError from "../utils/ApiError.js";
import { MAX_PRODUCT_IMAGES, MAX_PRODUCT_IMAGE_BYTES } from "../services/product-images.service.js";

const readPhotos = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: MAX_PRODUCT_IMAGES,
    fileSize: MAX_PRODUCT_IMAGE_BYTES,
    fields: 1,
    fieldSize: 64 * 1024,
    fieldNameSize: 16,
    fieldNestingDepth: 0,
  },
}).array("images", MAX_PRODUCT_IMAGES);

export function readProductUpload(req, res, next) {
  if (!req.is("multipart/form-data")) return next();

  return readPhotos(req, res, (error) => {
    if (error?.code === "LIMIT_FILE_SIZE") {
      return next(new ApiError(413, "Each photo must be 5 MB or smaller."));
    }
    if (error?.code === "LIMIT_FILE_COUNT" || error?.code === "LIMIT_UNEXPECTED_FILE") {
      return next(new ApiError(400, "You can upload up to five product photos."));
    }
    if (error) return next(new ApiError(400, "Could not read the product upload."));

    if (typeof req.body.product !== "string") {
      return next(new ApiError(400, "Product details are required."));
    }

    try {
      req.body = JSON.parse(req.body.product);
    } catch {
      return next(new ApiError(400, "Could not read the product details."));
    }
    return next();
  });
}
