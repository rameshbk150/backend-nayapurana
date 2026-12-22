const { Router } = require('express');
const { z } = require('zod');
const db = require('../../config/db');
const authenticate = require('../../middleware/authenticate');
const { authorize } = require('../../middleware/authorize');
const csrf = require('../../middleware/csrf');
const ApiError = require('../../utils/ApiError');
const { withTransaction } = require('../../utils/transaction');
const audit = require('../audit/audit.service');
const settings = require('./settings.service');

const platform = z.strictObject({ console_name: z.string().trim().min(1).max(80) });
const security = z.strictObject({
  session_hours: z.number().int().min(1).max(24),
  invitation_hours: z.number().int().min(1).max(168),
});
const router = Router();

router.get('/appearance', authenticate, async (req, res) => {
  const { console_name } = await settings.read();
  res.json({ success: true, settings: { console_name } });
});

router.use(authenticate, authorize('super_admin'), csrf);

router.get('/platform', async (req, res) => {
  const { console_name } = await settings.read();
  res.json({ success: true, settings: { console_name } });
});

router.get('/security', async (req, res) => {
  const { session_hours, invitation_hours } = await settings.read();
  res.json({ success: true, settings: { session_hours, invitation_hours } });
});

router.get('/ai', (req, res) => {
  res.json({ success: true, settings: { provider_configured: false } });
});

router.patch('/platform', async (req, res) => {
  const input = platform.safeParse(req.body);
  if (!input.success) throw new ApiError(400, 'Enter a console name of up to 80 characters.');
  await withTransaction(db, async (connection) => {
    const { console_name } = input.data;
    await connection.execute(
      'INSERT INTO admin_settings (id, console_name) VALUES (1, ?) ON DUPLICATE KEY UPDATE console_name = ?',
      [console_name, console_name],
    );
    await audit.record(req, { action: 'settings.updated', resource: 'settings', resourceId: 'platform', details: input.data }, connection);
  });
  res.json({ success: true });
});

router.patch('/security', async (req, res) => {
  const input = security.safeParse(req.body);
  if (!input.success) throw new ApiError(400, 'Enter a session duration of 1 to 24 hours and an invitation lifetime of 1 to 168 hours.');
  await withTransaction(db, async (connection) => {
    const { session_hours, invitation_hours } = input.data;
    await connection.execute(
      `INSERT INTO admin_settings (id, session_hours, invitation_hours) VALUES (1, ?, ?)
       ON DUPLICATE KEY UPDATE session_hours = ?, invitation_hours = ?`,
      [session_hours, invitation_hours, session_hours, invitation_hours],
    );
    await audit.record(req, { action: 'settings.updated', resource: 'settings', resourceId: 'security', details: input.data }, connection);
  });
  res.json({ success: true });
});

module.exports = router;
