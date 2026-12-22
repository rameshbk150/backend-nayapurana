import { randomUUID } from "node:crypto";
import { mkdir, open, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import env from "../config/env.js";
import ApiError from "../utils/ApiError.js";

export const MAX_PRODUCT_IMAGES = 5;
export const MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024;
export const PRODUCT_IMAGE_PATH = "/product-images";
export const productImageDirectory = env.PRODUCT_IMAGE_DIR
  ? resolve(env.PRODUCT_IMAGE_DIR)
  : fileURLToPath(new URL("../../uploads/product-images/", import.meta.url));

const signatures = {
  "image/jpeg": ["jpg", (bytes) => bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))],
  "image/png": ["png", (bytes) => bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))],
  "image/webp": ["webp", (bytes) => bytes.length >= 16 &&
    bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP" &&
    ["VP8 ", "VP8L", "VP8X"].includes(bytes.toString("ascii", 12, 16))],
};

export async function discardProductImages(images) {
  const results = await Promise.allSettled(images.map(({ name }) =>
    rm(join(productImageDirectory, name), { force: true })
  ));
  if (results.some(({ status }) => status === "rejected")) {
    console.error("Could not clean up an unsaved product photo.");
  }
}

export async function saveProductImages(files = []) {
  if (!files.length) return [];
  const validated = files.map(({ mimetype, buffer }) => {
    const format = Object.hasOwn(signatures, mimetype) && signatures[mimetype];
    if (!format || !format[1](buffer)) {
      throw new ApiError(400, "Choose valid JPG, PNG, or WebP photos.");
    }

    const name = randomUUID() + "." + format[0];
    return { buffer, image: { name, url: PRODUCT_IMAGE_PATH + "/" + name } };
  });

  await mkdir(productImageDirectory, { recursive: true });
  const images = [];
  try {
    for (const { buffer, image } of validated) {
      const file = await open(join(productImageDirectory, image.name), "wx");
      images.push(image);
      try {
        await file.writeFile(buffer);
      } finally {
        await file.close();
      }
    }
    return images;
  } catch (error) {
    await discardProductImages(images);
    throw error;
  }
}
