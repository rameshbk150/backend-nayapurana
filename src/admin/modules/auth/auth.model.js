const db = require('../../config/db');

exports.findLoginAccount = async (staffCode) => {
  const [rows] = await db.execute(
    `SELECT CAST(id AS CHAR) AS id, password_hash
     FROM staff_accounts WHERE staff_code = ? AND status = 'active'`,
    [staffCode],
  );
  return rows[0];
};

exports.lockAccount = async (connection, staffId) => {
  const [rows] = await connection.execute(
    `SELECT CAST(id AS CHAR) AS id, staff_code, password_hash, mfa_enabled,
            mfa_secret_encrypted, mfa_last_step
     FROM staff_accounts WHERE id = ? AND status = 'active' FOR UPDATE`,
    [staffId],
  );
  return rows[0];
};

exports.createChallenge = async (connection, account, id, tokenHash, ttl) => {
  await connection.execute(
    'UPDATE staff_mfa_challenges SET consumed_at = UTC_TIMESTAMP() WHERE staff_id = ? AND consumed_at IS NULL',
    [account.id],
  );
  if (!account.mfa_enabled && account.mfa_secret_encrypted) {
    await exports.storeEnrollmentSecret(connection, account.id, null);
  }
  await connection.execute(
    `INSERT INTO staff_mfa_challenges (id, staff_id, challenge_hash, expires_at)
     VALUES (?, ?, ?, TIMESTAMPADD(SECOND, ?, UTC_TIMESTAMP()))`,
    [id, account.id, tokenHash, ttl],
  );
};

exports.lockChallenge = async (connection, tokenHash) => {
  const [candidates] = await connection.execute(
    'SELECT CAST(staff_id AS CHAR) AS staff_id FROM staff_mfa_challenges WHERE challenge_hash = ?',
    [tokenHash],
  );
  if (!candidates.length) return {};

  // Login and MFA both lock the account before changing its challenges.
  const account = await exports.lockAccount(connection, candidates[0].staff_id);
  if (!account) return {};
  const [rows] = await connection.execute(
    `SELECT id, attempts FROM staff_mfa_challenges
     WHERE challenge_hash = ? AND consumed_at IS NULL AND expires_at > UTC_TIMESTAMP() FOR UPDATE`,
    [tokenHash],
  );
  return { account, challenge: rows[0] };
};

exports.storeEnrollmentSecret = async (connection, staffId, secret) => {
  await connection.execute('UPDATE staff_accounts SET mfa_secret_encrypted = ? WHERE id = ?', [secret, staffId]);
};

exports.recordChallengeFailure = async (connection, challengeId) => {
  await connection.execute('UPDATE staff_mfa_challenges SET attempts = attempts + 1 WHERE id = ?', [challengeId]);
};

exports.completeChallenge = async (connection, account, challengeId, step, session) => {
  await connection.execute(
    'UPDATE staff_mfa_challenges SET consumed_at = UTC_TIMESTAMP() WHERE id = ?',
    [challengeId],
  );
  await connection.execute(
    'UPDATE staff_accounts SET mfa_enabled = 1, mfa_last_step = ?, last_login_at = UTC_TIMESTAMP() WHERE id = ?',
    [step, account.id],
  );
  await connection.execute(
    `INSERT INTO staff_sessions
       (id, staff_id, token_hash, ip_address, user_agent, mfa_verified_at, last_activity_at, expires_at)
     VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP(), TIMESTAMPADD(SECOND, ?, UTC_TIMESTAMP()))`,
    [session.id, account.id, session.tokenHash, session.ip, session.userAgent, session.ttl],
  );
};

exports.findSession = async (tokenHash) => {
  const [rows] = await db.execute(
    `SELECT CAST(account.id AS CHAR) AS id, account.staff_code, account.name, account.email,
            role.role_key, role.name AS role_name,
            (SELECT JSON_ARRAYAGG(permission.permission_key)
             FROM staff_role_permissions AS grant_row
             JOIN staff_permissions AS permission ON permission.id = grant_row.permission_id
             WHERE grant_row.role_id = role.id) AS permissions
     FROM staff_sessions AS session
     JOIN staff_accounts AS account ON account.id = session.staff_id
     JOIN staff_roles AS role ON role.id = account.role_id
     WHERE session.token_hash = ? AND session.revoked_at IS NULL AND session.expires_at > UTC_TIMESTAMP()
       AND account.status = 'active' AND account.mfa_enabled = 1`,
    [tokenHash],
  );
  if (!rows.length) return null;

  await db.execute(
    `UPDATE staff_sessions SET last_activity_at = UTC_TIMESTAMP()
     WHERE token_hash = ? AND last_activity_at < UTC_TIMESTAMP() - INTERVAL 1 MINUTE`,
    [tokenHash],
  );
  return { ...rows[0], permissions: rows[0].permissions || [] };
};

exports.revokeSession = async (tokenHash) => {
  await db.execute(
    'UPDATE staff_sessions SET revoked_at = UTC_TIMESTAMP() WHERE token_hash = ? AND revoked_at IS NULL',
    [tokenHash],
  );
};

exports.revokeAllSessions = async (staffId, connection = db) => {
  await connection.execute(
    'UPDATE staff_sessions SET revoked_at = UTC_TIMESTAMP() WHERE staff_id = ? AND revoked_at IS NULL',
    [staffId],
  );
};
