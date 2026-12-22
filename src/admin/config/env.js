const { default: env } = require('../../config/env.js');

const developmentOrigins = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://admin.localhost:3001',
  'http://localhost:3001',
  'http://127.0.0.1:3001',
  'http://admin.localhost:3002',
  'http://localhost:3002',
  'http://127.0.0.1:3002',
];

const configuredOrigins = env.ADMIN_FRONTEND_ORIGIN.split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

module.exports = {
  adminOrigins: env.ADMIN_FRONTEND_ORIGIN || env.NODE_ENV === 'production'
    ? configuredOrigins
    : developmentOrigins,
  mfaEncryptionKey: env.MFA_ENCRYPTION_KEY,
  cookieSecure: env.NODE_ENV === 'production' || env.COOKIE_SECURE === 'true',
  cookieSameSite: env.COOKIE_SAME_SITE,
};
