const { z } = require('zod');
const db = require('../../config/db');
const authenticate = require('../../middleware/authenticate');
const { authorize } = require('../../middleware/authorize');
const csrf = require('../../middleware/csrf');
const ApiError = require('../../utils/ApiError');
const { readResource } = require('../../utils/readResource');
const { withTransaction } = require('../../utils/transaction');
const audit = require('../audit/audit.service');

const router = readResource({
  from: 'staff_roles AS r',
  fields: `r.id, r.name, r.role_key AS \`key\`, r.description, r.is_system_role,
    COALESCE(
      (SELECT JSON_ARRAYAGG(p.permission_key)
       FROM staff_role_permissions AS g
       JOIN staff_permissions AS p ON p.id = g.permission_id
       WHERE g.role_id = r.id),
      JSON_ARRAY()
    ) AS permissions`,
  search: ['r.name', 'r.role_key', 'r.description'],
  orderBy: 'r.name, r.id',
  id: 'r.id',
  permission: 'super_admin',
});

const roleInput = z.strictObject({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,49}$/),
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(255),
  permissions: z.array(z.string().min(1).max(100)).max(500),
});
const roleId = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().max(4294967295));
const guard = [csrf, authenticate, authorize('super_admin')];

async function saveRole(req, id) {
  const input = roleInput.safeParse(req.body);
  if (!input.success) throw new ApiError(400, 'Enter a name, valid role key, and known permissions.');
  const { key, name, description, permissions } = input.data;
  if (key === 'super_admin') throw new ApiError(403, 'The Super Administrator role is protected.');
  const selected = new Set(permissions);

  try {
    return await withTransaction(db, async (connection) => {
      let targetId = id;
      if (id) {
        const [[current]] = await connection.execute('SELECT role_key FROM staff_roles WHERE id = ? FOR UPDATE', [id]);
        if (!current) throw new ApiError(404, 'Role not found.');
        if (current.role_key === 'super_admin') throw new ApiError(403, 'The Super Administrator role is protected.');
        if (current.role_key !== key) throw new ApiError(400, 'The role key is fixed after creation.');
        await connection.execute('UPDATE staff_roles SET name = ?, description = ? WHERE id = ?', [name, description, id]);
      } else {
        const [created] = await connection.execute(
          'INSERT INTO staff_roles (role_key, name, description) VALUES (?, ?, ?)',
          [key, name, description],
        );
        targetId = created.insertId;
      }

      const [catalog] = await connection.execute('SELECT id, permission_key FROM staff_permissions');
      const grants = catalog.filter(({ permission_key }) => selected.has(permission_key));
      if (grants.length !== selected.size) throw new ApiError(400, 'Select permissions from the current permission catalog.');
      await connection.execute('DELETE FROM staff_role_permissions WHERE role_id = ?', [targetId]);
      if (grants.length) {
        await connection.execute(
          'INSERT INTO staff_role_permissions (role_id, permission_id) VALUES ' + grants.map(() => '(?, ?)').join(', '),
          grants.flatMap(({ id }) => [targetId, id]),
        );
      }
      await audit.record(req, {
        action: id ? 'role.updated' : 'role.created', resource: 'role', resourceId: String(targetId),
        details: { key, name, permissions: [...selected] },
      }, connection);
      return targetId;
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw new ApiError(409, 'That role key is already in use.');
    throw error;
  }
}

router.post('/', guard, async (req, res) => {
  const id = await saveRole(req);
  res.status(201).json({ success: true, id });
});

router.patch('/:id', guard, async (req, res) => {
  const id = roleId.safeParse(req.params.id);
  if (!id.success) throw new ApiError(404, 'Role not found.');
  await saveRole(req, id.data);
  res.json({ success: true });
});

module.exports = router;
