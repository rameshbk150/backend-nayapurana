import pool from "../config/db.js";

const reviewable = `
  sp.seller_status = 'active'
  AND sp.verification_status = 'pending'
  AND u.role = 'seller'
  AND u.status = 'active'
`;

// Include the details shown to the reviewer so a decision applies to that version of the profile.
const revision = `SHA2(JSON_ARRAY(
  sp.id, sp.updated_at, sp.seller_type, u.name, u.email,
  sp.shop_name, sp.shop_description, sp.business_email, sp.business_phone,
  sp.gst_number, sp.location, sp.address, sp.city, sp.state, sp.pincode
), 256)`;

export async function getPendingVerifications(after) {
  const [rows] = await pool.execute(
    `SELECT sp.id, sp.seller_type, u.name, u.email, sp.shop_name,
            sp.shop_description, sp.business_email, sp.business_phone,
            sp.gst_number, sp.location, sp.address, sp.city, sp.state,
            sp.pincode, ${revision} AS revision
     FROM seller_profiles sp
     INNER JOIN users u ON sp.user_id = u.id
     WHERE ${reviewable} AND sp.id > ?
     ORDER BY sp.id
     LIMIT 51`,
    [after]
  );

  const sellers = rows.slice(0, 50);
  return { sellers, nextCursor: rows.length > 50 ? sellers.at(-1).id : null };
}

export async function reviewSeller(id, status, expectedRevision) {
  const [result] = await pool.execute(
    `UPDATE seller_profiles sp
     INNER JOIN users u ON sp.user_id = u.id
     SET sp.verification_status = ?,
         sp.verified_at = CASE WHEN ? = 'verified' THEN NOW() ELSE NULL END
     WHERE sp.id = ? AND ${reviewable} AND ${revision} = ?`,
    [status, status, id, expectedRevision]
  );

  return result.affectedRows === 1;
}
