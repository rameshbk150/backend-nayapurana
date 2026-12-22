const { readResource } = require('../../utils/readResource');
const { utcTimestamp } = require('../../utils/adminDates');

const actor = "COALESCE(a.staff_code, IF(l.admin_id IS NULL, 'System', CONCAT('Staff #', l.admin_id)))";
const target = "NULLIF(CONCAT_WS(' #', l.resource, l.resource_id), '')";

module.exports = readResource({
  from: 'admin_audit_logs AS l LEFT JOIN staff_accounts AS a ON a.id = l.admin_id',
  fields: `CAST(l.id AS CHAR) AS id, ${actor} AS staff_code, l.action, ${target} AS target, ${utcTimestamp('l.created_at')} AS created_at`,
  search: [actor, 'l.action', target],
  orderBy: 'l.created_at DESC, l.id DESC',
  permission: 'audit.read',
});
