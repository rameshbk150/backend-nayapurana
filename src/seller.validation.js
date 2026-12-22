import { z } from "zod";

export const sellerProfileSchema = z.object({
  seller_type: z.enum(["individual", "business"]),

  shop_name: z.string().trim().max(150),

  shop_description: z.string().trim().max(3000),

  business_email: z.union([
    z.string().email().max(254),
    z.literal(""),
  ]),

  business_phone: z.union([
    z.string().regex(/^[0-9]{10}$/),
    z.literal(""),
  ]),

  gst_number: z.union([
    z.string().regex(/^[0-9A-Z]{15}$/),
    z.literal(""),
  ]),

  location: z.string().trim().max(150),

  address: z.string().trim().max(500),

  city: z.string().trim().max(100),

  state: z.string().trim().max(100),

  pincode: z.union([
    z.string().regex(/^[1-9][0-9]{5}$/),
    z.literal(""),
  ]),
}).strict().refine(
  (data) =>
    data.seller_type !== "business" ||
    data.shop_name.length >= 2,
  {
    message: "Shop name is required for business sellers.",
    path: ["shop_name"],
  }
);