const env = require('../config/env');
const ApiError = require('../utils/ApiError');

module.exports = (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (!env.adminOrigins.includes(req.get('origin'))) {
    return next(new ApiError(403, 'Invalid admin request origin'));
  }
  if (req.get('x-admin-request') !== '1') {
    return next(new ApiError(403, 'Missing or invalid X-Admin-Request header'));
  }
  next();
};
