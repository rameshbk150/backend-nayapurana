const { readResource } = require('../../utils/readResource');

module.exports = readResource({
  from: 'orders AS o JOIN users AS u ON u.id = o.buyer_id',
  fields: 'o.id, o.order_number, u.name AS buyer_name, o.total_amount, o.order_status AS status, o.created_at',
  search: ['o.order_number', 'u.name', 'o.order_status'],
  orderBy: 'o.id DESC',
  id: 'o.id',
  permission: 'orders.read',
});
