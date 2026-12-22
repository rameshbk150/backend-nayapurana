const { rateLimit } = require('express-rate-limit');

const options = {
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many requests' },
};

const isRead = (req) => ['GET', 'HEAD', 'OPTIONS'].includes(req.method);

module.exports = [
  rateLimit({ ...options, windowMs: 60 * 1000, limit: 300, skip: (req) => !isRead(req) }),
  rateLimit({ ...options, windowMs: 15 * 60 * 1000, limit: 100, skip: isRead }),
];
