const { Router } = require('express');
const { z } = require('zod');
const db = require('../../config/db');
const authenticate = require('../../middleware/authenticate');
const { authorize } = require('../../middleware/authorize');
const csrf = require('../../middleware/csrf');
const ApiError = require('../../utils/ApiError');
const { readResource } = require('../../utils/readResource');
const { withTransaction } = require('../../utils/transaction');
const { utcDateTime, utcTimestamp } = require('../../utils/adminDates');
const authModel = require('../auth/auth.model');
const audit = require('../audit/audit.service');
const invitations = require('./invitations.service');

const guard = [csrf, authenticate, authorize('super_admin')];
const router = Router();
const status = `CASE
  WHEN i.accepted_at IS NOT NULL THEN 'accepted'
  WHEN i.expires_at <= UTC_TIMESTAMP() THEN 'expired'
  ELSE 'pending'
END`;

readResource({
  path: '/invitations',
  from: 'staff_invitations AS i JOIN staff_roles AS r ON r.id = i.role_id',
  fields: `CAST(i.id AS CHAR) AS id, i.name, i.email, r.name AS role_name,
    ${status} AS status, ${utcTimestamp('i.created_at')} AS created_at, ${utcDateTime('i.expires_at')} AS expires_at`,
  search: ['i.name', 'i.email', 'r.name', status],
  orderBy: 'i.created_at DESC, i.id DESC',
  permission: 'super_admin',
}, router);

router.post('/invitations', guard, async (req, res) => {
  const token = await invitations.create(req);
  res.status(201).json({ success: true, token });
});

const change = z.strictObject({
  role_key: z.string().min(1).max(50),
  status: z.enum(['active', 'suspended', 'disabled']),
});

router.patch('/:id', guard, async (req, res) => {
  const { id } = req.params;
  if (!/^[1-9]\d{0,19}$/.test(id) || BigInt(id) > 18446744073709551615n) throw new ApiError(404, 'Staff account not found.');
  const input = change.safeParse(req.body);
  if (!input.success) throw new ApiError(400, 'Select a staff role and status.');
  const { role_key, status } = input.data;
  await withTransaction(db, async (connection) => {
    const [[account]] = await connection.execute(
      `SELECT s.role_id, s.status, r.role_key
       FROM staff_accounts AS s JOIN staff_roles AS r ON r.id = s.role_id WHERE s.id = ? FOR UPDATE`,
      [id],
    );
    if (!account) throw new ApiError(404, 'Staff account not found.');
    if (account.role_key === 'super_admin' || role_key === 'super_admin') {
      throw new ApiError(403, 'The Super Administrator role is protected.');
    }
    if (account.status === 'invited') throw new ApiError(409, 'This staff member must first accept their invitation.');
    const [[role]] = await connection.execute('SELECT id FROM staff_roles WHERE role_key = ?', [role_key]);
    if (!role) throw new ApiError(400, 'Select an available staff role.');
    if (account.role_id === role.id && account.status === status) return;

    await connection.execute('UPDATE staff_accounts SET role_id = ?, status = ? WHERE id = ?', [role.id, status, id]);
    await authModel.revokeAllSessions(id, connection);
    await connection.execute(
      'UPDATE staff_mfa_challenges SET consumed_at = UTC_TIMESTAMP() WHERE staff_id = ? AND consumed_at IS NULL',
      [id],
    );
    await audit.record(req, { action: 'staff.updated', resource: 'staff', resourceId: id, details: input.data }, connection);
  });
  res.json({ success: true });
});

const fields = 'CAST(s.id AS CHAR) AS id, s.staff_code, s.name, s.email, r.name AS role_name, r.role_key, s.status';
module.exports = readResource({
  from: 'staff_accounts AS s JOIN staff_roles AS r ON r.id = s.role_id',
  fields,
  detailFields: `${fields}, ${utcTimestamp('s.created_at')} AS created_at,
    ${utcDateTime('s.last_login_at')} AS last_login_at, IF(s.mfa_enabled, 'Enrolled', 'Pending enrollment') AS mfa`,
  search: ['s.staff_code', 's.name', 's.email', 'r.name', 's.status'],
  orderBy: 's.id DESC',
  id: 's.id',
  permission: 'super_admin',
}, router);
