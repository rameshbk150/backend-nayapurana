const env = require('../config/env');

exports.options = (overrides = {}) => ({
  httpOnly: true,
  secure: env.cookieSecure,
  sameSite: env.cookieSameSite,
  path: '/',
  ...overrides,
});
