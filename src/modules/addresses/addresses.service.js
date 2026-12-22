import pool from "../../config/db.js";
import ApiError from "../../utils/ApiError.js";

export const addressFields = "id, full_name, phone, address_line, landmark, city, state, pincode, address_type, is_default";

export async function getOwnedAddress(userId, id, connection = pool) {
  const [[address]] = await connection.execute(`SELECT ${addressFields} FROM user_addresses WHERE id = ? AND user_id = ?`, [id, userId]);
  if (!address) throw new ApiError(404, "Address not found.");
  return address;
}
