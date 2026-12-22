const test = require('node:test');
const assert = require('node:assert/strict');
require('./environment.cjs');
const csrf = require('../../src/admin/middleware/csrf');

const allowedOrigin = 'https://admin.example.test';

function runCsrf(headers) {
  let error;
  csrf({
    method: 'POST',
    get: (name) => headers[name.toLowerCase()],
  }, {}, (nextError) => {
    error = nextError;
  });
  return error;
}

test('CSRF middleware allows an allowed origin with the admin request header', () => {
  assert.equal(runCsrf({ origin: allowedOrigin, 'x-admin-request': '1' }), undefined);
});

test('CSRF middleware rejects invalid origins and missing admin request headers', () => {
  assert.equal(runCsrf({ origin: 'https://untrusted.example.test', 'x-admin-request': '1' }).statusCode, 403);
  assert.match(runCsrf({ origin: allowedOrigin }).message, /X-Admin-Request/);
});
