const test = require('node:test');
const assert = require('node:assert/strict');
require('./environment.cjs');

async function startApp(t) {
  const { default: app } = await import('../../src/app.js');
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  return `http://127.0.0.1:${server.address().port}`;
}

test('admin and marketplace sign-in routes share the listener', async (t) => {
  const base = await startApp(t);

  const admin = await fetch(base + '/api/admin/auth/login');
  const marketplace = await fetch(base + '/api/auth/login');
  for (const response of [admin, marketplace]) {
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'POST');
  }
  assert.equal((await admin.json()).code, 'METHOD_NOT_ALLOWED');
  assert.equal((await marketplace.json()).message, 'Use POST to sign in.');
});

test('staff MFA keeps its request parser, origin checks, and preflight headers', async (t) => {
  const base = await startApp(t);
  const endpoint = base + '/api/admin/auth/verify-mfa';
  const headers = { Origin: 'https://admin.example.test', 'X-Admin-Request': '1' };
  const preflight = await fetch(endpoint, {
    method: 'OPTIONS',
    headers: {
      Origin: headers.Origin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type,x-admin-request',
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), headers.Origin);
  assert.match(preflight.headers.get('access-control-allow-headers'), /X-Admin-Request/i);

  const mfa = await fetch(endpoint, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify('123456'),
  });
  assert.equal(mfa.status, 401);
  assert.match((await mfa.json()).message, /MFA challenge/);

  const rejected = await fetch(endpoint, {
    method: 'POST',
    headers: { ...headers, Origin: 'https://marketplace.example.test' },
  });
  assert.equal(rejected.status, 403);
  assert.equal(rejected.headers.get('access-control-allow-origin'), null);
});

test('seller list, marketplace review queue, and review update keep their own authentication', async (t) => {
  const base = await startApp(t);
  const endpoint = base + '/api/admin/sellers';
  const marketOrigin = 'https://marketplace.example.test';
  const staffOrigin = 'https://admin.example.test';

  const staffList = await fetch(endpoint + '?page=1', {
    headers: { Origin: staffOrigin, Cookie: 'access_token=invalid' },
  });
  assert.equal(staffList.status, 401);
  assert.equal(staffList.headers.get('access-control-allow-origin'), staffOrigin);
  assert.equal((await staffList.json()).code, 'UNAUTHENTICATED');

  const reviewQueue = await fetch(endpoint + '?after=0', {
    headers: { Origin: marketOrigin, Cookie: 'admin_session=invalid' },
  });
  assert.equal(reviewQueue.status, 401);
  assert.equal(reviewQueue.headers.get('access-control-allow-origin'), marketOrigin);
  assert.equal((await reviewQueue.json()).message, 'Authentication required.');

  const review = await fetch(endpoint + '/1/verification', {
    method: 'PATCH',
    headers: { Origin: marketOrigin },
  });
  assert.equal(review.status, 401);
  assert.equal((await review.json()).message, 'Authentication required.');
});
