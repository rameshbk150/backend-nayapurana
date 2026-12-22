import { getCart, writeCart } from "../models/cart.model.js";

export async function getCartItems(req, res) {
  const items = await getCart(req.user.id);
  res.json({ success: true, items });
}

export async function syncCartItems(req, res) {
  const { items, merge } = req.validatedBody;
  const mode = req.method === "PUT" ? "replace" : merge ? "merge" : "patch";
  const cart = await writeCart(req.user.id, items, mode);
  res.json({ success: true, items: cart });
}
