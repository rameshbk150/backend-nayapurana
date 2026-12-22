const ApiError = require('../utils/ApiError');

function hasPermission(staff, permission) {
  return staff?.role_key === 'super_admin' || (
    permission !== 'super_admin' && Array.isArray(staff?.permissions) && staff.permissions.includes(permission)
  );
}

exports.hasPermission = hasPermission;

exports.authorize = (...permissions) => (req, res, next) => {
  if (!req.admin) return next(new ApiError(401, 'Authentication required'));
  if (!permissions.every((permission) => hasPermission(req.admin, permission))) {
    return next(new ApiError(403, 'Insufficient permissions'));
  }
  next();
};
