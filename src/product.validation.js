import { z } from "zod";

export const productSchema = z.object({
  category_id: z.number().int().positive(),

  name: z.string().trim().min(3).max(200),

  description: z.string().trim().min(10).max(10000),

  price: z.number().positive().max(9999999999.99),

  original_price: z.number()
    .nonnegative()
    .max(9999999999.99)
    .nullable()
    .optional(),

  product_condition: z.enum([
    "new",
    "like_new",
    "good",
    "fair",
    "used",
  ]),

  stock: z.number().int().min(1).max(10000).default(1),

  brand: z.string().trim().max(100).default(""),

  location: z.string().trim().min(2).max(150),

  city: z.string().trim().max(100).default(""),

  is_negotiable: z.boolean().default(false),
}).strict();

export const createProductSchema = productSchema.extend({
  publish: z.boolean().default(false),
});
