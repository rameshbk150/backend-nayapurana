import pool from "../config/db.js";

export const createSession = async ({
  id,
  userId,
  tokenHash,
  rememberMe,
  expiresAt,
}) => {
  await pool.execute(
    `INSERT INTO auth_sessions
     (
       id,
       user_id,
       refresh_token_hash,
       remember_me,
       expires_at
     )
     VALUES (?, ?, ?, ?, ?)`,
    [
      id,
      userId,
      tokenHash,
      rememberMe,
      expiresAt,
    ]
  );
};

export const findActiveSession = async (sessionId, userId) => {
  const [rows] = await pool.execute(
    `SELECT id, user_id, remember_me, expires_at
     FROM auth_sessions
     WHERE id = ?
       AND user_id = ?
       AND revoked_at IS NULL
       AND expires_at > UTC_TIMESTAMP()
     LIMIT 1`,
    [sessionId, userId]
  );

  return rows[0] || null;
};

export const findSessionByToken = async (tokenHash) => {
  const [rows] = await pool.execute(
    `SELECT *
     FROM auth_sessions
     WHERE refresh_token_hash = ?
       AND revoked_at IS NULL
       AND expires_at > UTC_TIMESTAMP()
     LIMIT 1`,
    [tokenHash]
  );

  return rows[0] || null;
};

export const rotateSessionToken = async (
  sessionId,
  oldHash,
  newHash
) => {
  const [result] = await pool.execute(
    `UPDATE auth_sessions
     SET refresh_token_hash = ?
     WHERE id = ?
       AND refresh_token_hash = ?
       AND revoked_at IS NULL
       AND expires_at > UTC_TIMESTAMP()`,
    [newHash, sessionId, oldHash]
  );

  return result.affectedRows === 1;
};

export const revokeSession = async (sessionId) => {
  await pool.execute(
    `UPDATE auth_sessions
     SET revoked_at = UTC_TIMESTAMP()
     WHERE id = ?`,
    [sessionId]
  );
};

export const revokeAllSessions = async (userId) => {
  await pool.execute(
    `UPDATE auth_sessions
     SET revoked_at = UTC_TIMESTAMP()
     WHERE user_id = ?
       AND revoked_at IS NULL`,
    [userId]
  );
};