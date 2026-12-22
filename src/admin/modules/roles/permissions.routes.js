const { readResource } = require('../../utils/readResource');

module.exports = readResource({
  from: 'staff_permissions AS p',
  fields: 'p.id, p.permission_key AS `key`, p.module, p.description',
  search: ['p.permission_key', 'p.module', 'p.description'],
  orderBy: 'p.permission_key',
  permission: 'super_admin',
});
