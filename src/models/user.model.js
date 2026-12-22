import pool from "../config/db.js";

// Find user by email for authentication
export const findUserByEmail = async (email) => {
  const [rows] = await pool.execute(
    `SELECT id, name, email, phone, password,
            role, status, email_verified_at
     FROM users
     WHERE email = ?
     LIMIT 1`,
    [email]
  );

  return rows[0] || null;
};

// Get safe user information
export const findUserById = async (id) => {
  const [rows] = await pool.execute(
    `SELECT
        id,
        name,
        email,
        phone,
        role,
        status,
        avatar,
        bio,
        location,
        address,
        city,
        state,
        pincode,
        email_verified_at,
        created_at,
        updated_at,
        last_login_at
     FROM users
     WHERE id = ?
     LIMIT 1`,
    [id]
  );

  return rows[0] || null;
};

export const markEmailVerified = async (userId, email) => {
  const [result] = await pool.execute(
    `UPDATE users
     SET email_verified_at = UTC_TIMESTAMP()
     WHERE id = ? AND CAST(email AS BINARY) = CAST(? AS BINARY)
       AND status = 'active' AND email_verified_at IS NULL`,
    [userId, email]
  );

  if (result.affectedRows > 0) return true;

  const user = await findUserById(userId);
  return user?.email === email && user.status === "active" && Boolean(user.email_verified_at);
};

// Register new user
export const createUser = async (data) => {
  const {
    name,
    email,
    phone,
    password,
    role
  } = data;

  if (!["customer", "seller"].includes(role)) {
    throw new Error("Invalid registration role.");
  }

  const connection = await pool.getConnection();
  let userId;

  try {
    await connection.beginTransaction();

    const [result] = await connection.execute(
      `INSERT INTO users
        (name, email, phone, password, role, terms_accepted_at)
       VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
      [name, email, phone || null, password, role]
    );

    userId = result.insertId;

    await connection.execute(
      `INSERT INTO buyer_profiles (user_id)
       VALUES (?)`,
      [userId]
    );

    if (role === "seller") {
      await connection.execute(
        `INSERT INTO seller_profiles (user_id, seller_type, verification_status)
         VALUES (?, 'individual', 'pending')`,
        [userId]
      );
    }

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  return findUserById(userId);
};

// Update last login
export const updateLastLogin = async (userId) => {
  await pool.execute(
    `UPDATE users
     SET last_login_at = UTC_TIMESTAMP()
     WHERE id = ?`,
    [userId]
  );
};

// Update user profile
export const updateUserProfile = async (userId, data) => {
  const {
    name,
    phone,
    bio,
    location,
    address,
    city,
    state,
    pincode
  } = data;

  await pool.execute(
    `UPDATE users
     SET
        name = ?,
        phone = ?,
        bio = ?,
        location = ?,
        address = ?,
        city = ?,
        state = ?,
        pincode = ?,
        updated_at = CURRENT_TIMESTAMP
     WHERE id = ?
       AND status = 'active'`,
    [
      name,
      phone || null,
      bio || null,
      location || null,
      address || null,
      city || null,
      state || null,
      pincode || null,
      userId
    ]
  );

  const user = await findUserById(userId);

  return user?.status === "active" ? user : null;
};
