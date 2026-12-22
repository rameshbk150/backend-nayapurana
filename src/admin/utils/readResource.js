const { Router } = require('express');
const db = require('../config/db');
const authenticate = require('../middleware/authenticate');
const { authorize } = require('../middleware/authorize');
const ApiError = require('./ApiError');
const { getPagination, getSearch } = require('./pagination');

// Resource definitions contain fixed SQL. Request values go through placeholders.
exports.readResource = ({
  from, fields, detailFields = fields, search, permission, orderBy, id, where = '1 = 1', path = '/',
}, router = Router()) => {
  const access = [authenticate, authorize(permission)];

  router.get(path, access, async (req, res) => {
    const { limit, offset } = getPagination(req.query);
    const query = getSearch(req.query);
    const term = `%${query.replace(/[!%_]/g, '!$&')}%`;
    const filter = query ? ` AND (${search.map((column) => `${column} LIKE ? ESCAPE '!'`).join(' OR ')})` : '';
    const bindings = query ? search.map(() => term) : [];
    const scope = `FROM ${from} WHERE (${where})${filter}`;

    const [pageResult, countResult] = await Promise.all([
      db.execute(`SELECT ${fields} ${scope} ORDER BY ${orderBy} LIMIT ? OFFSET ?`, [
        ...bindings, limit, offset,
      ]),
      db.execute(`SELECT COUNT(*) AS total ${scope}`, bindings),
    ]);
    const [items] = pageResult;
    const [[{ total }]] = countResult;
    res.json({ success: true, items, total });
  });

  if (id) {
    const detailPath = path === '/' ? '/:id' : `${path}/:id`;
    router.get(detailPath, access, async (req, res) => {
      const recordId = req.params.id;
      if (!/^[1-9]\d{0,19}$/.test(recordId) || BigInt(recordId) > 18446744073709551615n) {
        throw new ApiError(404, 'Record not found');
      }
      const [[item]] = await db.execute(
        `SELECT ${detailFields} FROM ${from} WHERE (${where}) AND ${id} = CAST(? AS UNSIGNED)`,
        [recordId],
      );
      if (!item) throw new ApiError(404, 'Record not found');
      res.json({ success: true, item });
    });
  }
  return router;
};
