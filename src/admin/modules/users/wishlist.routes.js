const { readResource } = require('../../utils/readResource');

module.exports = readResource({
  from: `products AS p
    JOIN (SELECT product_id, COUNT(*) AS saved_count FROM wishlist GROUP BY product_id) AS w ON w.product_id = p.id`,
  fields: 'p.id, p.name AS product_title, w.saved_count',
  search: ['p.name'],
  orderBy: 'w.saved_count DESC, p.id',
  permission: 'users.read',
});
