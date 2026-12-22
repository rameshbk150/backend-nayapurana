import { getBuyerOrders, placeBuyerOrder } from "../models/order.model.js";
import ApiError from "../utils/ApiError.js";

export async function listOrders(req, res) {
  const { before } = req.query;
  if (before !== undefined &&
      (typeof before !== "string" || !/^[1-9]\d{0,9}$/.test(before) || Number(before) > 4294967295)) {
    throw new ApiError(400, "Invalid order page cursor.");
  }

  res.json({ success: true, ...await getBuyerOrders(req.user.id, Number(before)) });
}

export async function createOrder(req, res) {
  const { orders, created } = await placeBuyerOrder(req.user.id, req.validatedBody);
  res.status(created ? 201 : 200).json({ success: true, orders });
}
