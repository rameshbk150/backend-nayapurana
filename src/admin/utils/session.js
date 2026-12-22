const { createHash, randomUUID } = require('node:crypto');

exports.createSessionId = randomUUID;
exports.hashToken = (token) => createHash('sha256').update(token).digest('hex');
exports.isValidToken = (token) => typeof token === 'string' && /^[a-f0-9]{64}$/.test(token);
exports.sessionCookie = 'admin_session';
exports.challengeCookie = 'admin_mfa_challenge';
