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
const audit = require('../audit/audit.service');

const router = Router();
const status = `CASE
  WHEN s.revoked_at IS NOT NULL THEN 'revoked'
  WHEN s.expires_at <= UTC_TIMESTAMP() THEN 'expired'
  ELSE 'active'
END`;

readResource({
  path: '/sessions',
  from: 'staff_sessions AS s JOIN staff_accounts AS a ON a.id = s.staff_id',
  fields: `s.id, a.staff_code, ${status} AS status, ${utcTimestamp('s.created_at')} AS created_at,
    ${utcDateTime('s.last_activity_at')} AS last_activity_at, ${utcDateTime('s.expires_at')} AS expires_at`,
  search: ['a.staff_code', status],
  orderBy: 's.created_at DESC, s.id',
  permission: 'super_admin',
}, router);

readResource({
  path: '/login-attempts',
  from: 'staff_login_attempts AS a',
  fields: `CAST(a.id AS CHAR) AS id, a.staff_code, a.stage, a.outcome, a.ip_address,
    ${utcTimestamp('a.created_at')} AS created_at`,
  search: ['a.staff_code', 'a.stage', 'a.outcome', 'a.ip_address'],
  orderBy: 'a.created_at DESC, a.id DESC',
  permission: 'super_admin',
}, router);

router.delete('/sessions/:id', csrf, authenticate, authorize('super_admin'), async (req, res) => {
  const id = z.uuid().safeParse(req.params.id);
  if (!id.success) throw new ApiError(404, 'Session not found.');
  await withTransaction(db, async (connection) => {
    const [result] = await connection.execute(
      'UPDATE staff_sessions SET revoked_at = UTC_TIMESTAMP() WHERE id = ? AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP()',
      [id.data],
    );
    if (!result.affectedRows) throw new ApiError(409, 'This session is no longer active.');
    await audit.record(req, { action: 'session.revoked', resource: 'session', resourceId: id.data }, connection);
  });
  res.json({ success: true });
});

module.exports = router;
