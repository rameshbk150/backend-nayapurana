const { randomBytes } = require('node:crypto');
const { z } = require('zod');
const db = require('../../config/db');
const ApiError = require('../../utils/ApiError');
const { randomToken } = require('../../utils/encryption');
const password = require('../../utils/password');
const { hashToken, isValidToken } = require('../../utils/session');
const { withTransaction } = require('../../utils/transaction');
const audit = require('../audit/audit.service');
const settings = require('../settings/settings.service');

const invitation = z.strictObject({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  role_key: z.string().trim().min(1).max(50),
});
const acceptance = z.strictObject({
  token: z.string().refine(isValidToken),
  password: z.string().min(15).max(128),
});
const activeInvite = 'token_hash = ? AND accepted_at IS NULL AND expires_at > UTC_TIMESTAMP()';
const invalidInvite = () => new ApiError(404, 'This invitation has expired or is no longer valid.');

exports.create = async (req) => {
  const input = invitation.safeParse(req.body);
  if (!input.success) throw new ApiError(400, 'Enter a name and valid work email, and select a role.');
  const { name, email, role_key } = input.data;
  const token = randomToken();

  await withTransaction(db, async (connection) => {
    const [[role]] = await connection.execute(
      "SELECT id FROM staff_roles WHERE role_key = ? AND role_key <> 'super_admin'",
      [role_key],
    );
    if (!role) throw new ApiError(400, 'Select an available staff role.');
    const { invitation_hours } = await settings.read(connection);
    const tokenHash = hashToken(token);
    await connection.execute(
      `INSERT INTO staff_invitations (name, email, role_id, token_hash, created_by, expires_at)
       VALUES (?, ?, ?, ?, ?, TIMESTAMPADD(HOUR, ?, UTC_TIMESTAMP()))
       ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id), name = ?, role_id = ?, token_hash = ?,
       created_by = ?, created_at = CURRENT_TIMESTAMP, expires_at = TIMESTAMPADD(HOUR, ?, UTC_TIMESTAMP()), accepted_at = NULL`,
      [name, email, role.id, tokenHash, req.admin.id, invitation_hours,
       name, role.id, tokenHash, req.admin.id, invitation_hours],
    );
    const [[account]] = await connection.execute('SELECT id FROM staff_accounts WHERE email = ? FOR UPDATE', [email]);
    if (account) throw new ApiError(409, 'A staff account already uses this email.');
    const [[{ id }]] = await connection.execute('SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id');
    await audit.record(req, {
      action: 'staff.invited', resource: 'invitation', resourceId: id, details: { role_key },
    }, connection);
  });
  return token;
};

exports.accept = async (req) => {
  const input = acceptance.safeParse(req.body);
  if (!input.success) throw new ApiError(400, 'A valid invitation link and a password of at least 15 characters are required.');
  const tokenHash = hashToken(input.data.token);
  const [[pending]] = await db.execute(`SELECT id FROM staff_invitations WHERE ${activeInvite}`, [tokenHash]);
  if (!pending) throw invalidInvite();

  const hash = await password.hash(input.data.password);
  const staffCode = 'ADM-' + randomBytes(8).toString('hex').toUpperCase();
  try {
    await withTransaction(db, async (connection) => {
      const [[invite]] = await connection.execute(
        `SELECT CAST(i.id AS CHAR) AS id, i.name, i.email, i.role_id, CAST(i.created_by AS CHAR) AS created_by
         FROM staff_invitations AS i JOIN staff_roles AS r ON r.id = i.role_id
         WHERE ${activeInvite} AND r.role_key <> 'super_admin' FOR UPDATE`,
        [tokenHash],
      );
      if (!invite) throw invalidInvite();
      await connection.execute(
        `INSERT INTO staff_accounts (staff_code, name, email, password_hash, role_id, status, created_by)
         VALUES (?, ?, ?, ?, ?, 'active', ?)`,
        [staffCode, invite.name, invite.email, hash, invite.role_id, invite.created_by],
      );
      await connection.execute('UPDATE staff_invitations SET accepted_at = UTC_TIMESTAMP() WHERE id = ?', [invite.id]);
      const [[{ id }]] = await connection.execute('SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id');
      await audit.record(req, { adminId: id, action: 'staff.invitation_accepted',
        resource: 'invitation', resourceId: String(invite.id) }, connection);
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw invalidInvite();
    throw error;
  }
  return staffCode;
};
