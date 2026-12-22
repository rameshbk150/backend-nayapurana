const { readResource } = require('../../utils/readResource');

module.exports = readResource({
  from: 'orders AS o',
  fields: 'o.id, o.order_number AS reference, o.total_amount AS amount, o.payment_status AS status, o.created_at',
  search: ['o.order_number', 'o.payment_status'],
  orderBy: 'o.id DESC',
  permission: 'finance.read',
});
