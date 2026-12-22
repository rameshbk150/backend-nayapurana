const { readResource } = require('../../utils/readResource');

module.exports = readResource({
  from: 'categories AS c',
  fields: 'c.id, c.name, c.slug, c.description, c.status',
  search: ['c.name', 'c.slug', 'c.description', 'c.status'],
  orderBy: 'c.name, c.id',
  id: 'c.id',
  permission: 'categories.read',
});
