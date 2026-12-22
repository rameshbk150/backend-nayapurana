const { readResource } = require('../../utils/readResource');

module.exports = readResource({
  from: 'users AS u',
  fields: 'u.id, u.name, u.email, u.role, u.status, u.created_at',
  search: ['u.name', 'u.email', 'u.role', 'u.status'],
  orderBy: 'u.id DESC',
  id: 'u.id',
  permission: 'users.read',
});
