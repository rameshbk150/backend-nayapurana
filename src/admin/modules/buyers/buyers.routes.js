const { readResource } = require('../../utils/readResource');

module.exports = readResource({
  from: 'buyer_profiles AS b JOIN users AS u ON u.id = b.user_id',
  fields: 'b.id, u.name, u.email, u.status, b.created_at',
  search: ['u.name', 'u.email', 'u.status'],
  orderBy: 'b.id DESC',
  permission: 'users.read',
});
