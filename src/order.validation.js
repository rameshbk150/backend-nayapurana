import { z } from "zod";

export const maxCheckoutItems = 20;
const productId = z.number().int().min(1).max(4294967295);

export const checkoutProductsSchema = z.array(productId).min(1).max(maxCheckoutItems);

export const checkoutSchema = z.object({
  request_id: z.uuid().transform((id) => id.toLowerCase()),
  from_cart: z.literal(true).optional(),
  items: z.array(z.object({
    product_id: productId,
    quantity: z.number().int().min(1).max(10000),
    unit_price: z.string().regex(/^(?:0|[1-9]\d{0,9})\.\d{2}$/),
  }).strict()).min(1).max(maxCheckoutItems).refine(
    (items) => new Set(items.map((item) => item.product_id)).size === items.length,
    { message: "Each product can only appear once in a checkout." }
  ),
}).strict();
