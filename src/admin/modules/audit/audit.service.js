const db = require('../../config/db');

exports.create = async (log, connection = db) => {
  await connection.execute(
    'INSERT INTO admin_audit_logs (admin_id, action, resource, resource_id, details, ip_address, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [
      log.adminId || null,
      log.action,
      log.resource || null,
      log.resourceId || null,
      log.details ? JSON.stringify(log.details) : null,
      log.ipAddress || null,
      log.userAgent || null,
    ],
  );
};

exports.record = (req, log, connection) => exports.create({
  adminId: req.admin?.id,
  ipAddress: req.ip,
  userAgent: req.get('user-agent')?.slice(0, 255),
  ...log,
}, connection);
