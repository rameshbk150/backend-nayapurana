const service = require('../modules/auth/auth.service');
const ApiError = require('../utils/ApiError');
const { sessionCookie } = require('../utils/session');

function readToken(req) {
  return req.cookies?.[sessionCookie] || req.get('authorization')?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1];
}

module.exports = async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  const staff = await service.readSession(readToken(req));
  if (!staff) throw new ApiError(401, 'Authentication required');
  req.admin = staff;
  next();
};

module.exports.readToken = readToken;
