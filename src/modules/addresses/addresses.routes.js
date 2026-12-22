import express from "express";
import { z } from "zod";
import pool from "../../config/db.js";
import { requireAuth } from "../../middleware/auth.middleware.js";
import { authorize } from "../../middleware/role.middleware.js";
import { validate } from "../../middleware/validate.middleware.js";
import { numericId, parse, transaction } from "../../shared/operations.js";
import ApiError from "../../utils/ApiError.js";
import { addressFields, getOwnedAddress } from "./addresses.service.js";

const addressSchema = z.strictObject({
  full_name: z.string().trim().min(2).max(100),
  phone: z.string().trim().regex(/^\+?[1-9]\d{9,14}$/),
  address_line: z.string().trim().min(5).max(500),
  landmark: z.string().trim().max(150).default(""),
  city: z.string().trim().min(2).max(100),
  state: z.string().trim().min(2).max(100),
  pincode: z.string().trim().regex(/^[1-9]\d{5}$/),
  address_type: z.enum(["home", "office", "other"]).default("home"),
  is_default: z.boolean().default(false),
});

async function saveAddress(userId, addressId, input) {
  return transaction(async (connection) => {
    await connection.execute("SELECT id FROM users WHERE id = ? FOR UPDATE", [userId]);
    const [addresses] = await connection.execute("SELECT id, is_default FROM user_addresses WHERE user_id = ?", [userId]);
    const previous = addresses.find(({ id }) => id === addressId);
    if (addressId && !previous) throw new ApiError(404, "Address not found.");
    if (!addressId && addresses.length >= 20) throw new ApiError(409, "You can save up to 20 addresses.");

    const isDefault = input.is_default || previous?.is_default === 1 || addresses.length === 0;
    const values = [input.full_name, input.phone, input.address_line, input.landmark || null, input.city,
      input.state, input.pincode, input.address_type, isDefault];
    if (isDefault) await connection.execute("UPDATE user_addresses SET is_default = 0 WHERE user_id = ?", [userId]);

    if (addressId) {
      await connection.execute(`UPDATE user_addresses SET full_name = ?, phone = ?, address_line = ?, landmark = ?,
        city = ?, state = ?, pincode = ?, address_type = ?, is_default = ? WHERE id = ? AND user_id = ?`,
      [...values, addressId, userId]);
      return getOwnedAddress(userId, addressId, connection);
    }

    const [result] = await connection.execute(`INSERT INTO user_addresses
      (user_id, full_name, phone, address_line, landmark, city, state, pincode, address_type, is_default)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [userId, ...values]);
    return getOwnedAddress(userId, result.insertId, connection);
  });
}

const router = express.Router();
router.use(requireAuth, authorize("customer", "seller"));
router.use((req, res, next) => { res.set("Cache-Control", "no-store"); next(); });

router.get("/", async (req, res) => {
  const [addresses] = await pool.execute(`SELECT ${addressFields} FROM user_addresses WHERE user_id = ? ORDER BY is_default DESC, id`, [req.user.id]);
  res.json({ success: true, addresses });
});
router.post("/", validate(addressSchema), async (req, res) => {
  const address = await saveAddress(req.user.id, null, req.validatedBody);
  res.status(201).json({ success: true, address });
});
router.put("/:id", validate(addressSchema), async (req, res) => {
  const address = await saveAddress(req.user.id, parse(numericId, req.params.id), req.validatedBody);
  res.json({ success: true, address });
});
router.delete("/:id", async (req, res) => {
  const id = parse(numericId, req.params.id);
  await transaction(async (connection) => {
    await connection.execute("SELECT id FROM users WHERE id = ? FOR UPDATE", [req.user.id]);
    const address = await getOwnedAddress(req.user.id, id, connection);
    await connection.execute("DELETE FROM user_addresses WHERE id = ? AND user_id = ?", [id, req.user.id]);
    if (address.is_default) {
      await connection.execute("UPDATE user_addresses SET is_default = 1 WHERE user_id = ? ORDER BY id LIMIT 1", [req.user.id]);
    }
  });
  res.json({ success: true });
});

export default router;
