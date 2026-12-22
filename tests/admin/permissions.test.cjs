const test = require('node:test');
const assert = require('node:assert/strict');
const { authorize } = require('../../src/admin/middleware/authorize');

function checkAccess(admin, permission) {
  let status;
  authorize(permission)({ admin }, {}, (error) => {
    status = error?.statusCode ?? 200;
  });
  return status;
}

test('authorize allows staff with the requested permission', () => {
  assert.equal(checkAccess({ permissions: ['users.read'] }, 'users.read'), 200);
});

test('authorize denies missing sessions and missing permissions', () => {
  assert.equal(checkAccess(undefined, 'users.read'), 401);
  assert.equal(checkAccess({ permissions: ['products.read'] }, 'users.read'), 403);
});

test('super administrator access depends on the staff role', () => {
  assert.equal(checkAccess({ role_key: 'super_admin' }, 'users.read'), 200);
  assert.equal(checkAccess({ role_key: 'super_admin' }, 'super_admin'), 200);
  assert.equal(checkAccess({ role_key: 'admin', permissions: ['super_admin'] }, 'super_admin'), 403);
});
