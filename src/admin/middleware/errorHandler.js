const ApiError = require('../utils/ApiError');
const { default: MarketplaceApiError } = require('../../utils/ApiError.js');

const errorCodes = {
  400: 'INVALID_REQUEST',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  429: 'RATE_LIMITED',
};

module.exports = (err, req, res, next) => {
  if (res.headersSent) return next(err);

  const isClientError = err.expose && Number.isInteger(err.status) && err.status >= 400 && err.status < 500;
  const statusCode = err instanceof ApiError || err instanceof MarketplaceApiError
    ? err.statusCode : isClientError ? err.status : 500;
  if (statusCode >= 500) console.error('Admin API request failed', err.code || err.name);

  res.status(statusCode).json({
    success: false,
    code: errorCodes[statusCode] || (statusCode >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_FAILED'),
    message: statusCode >= 500 ? 'Internal server error' : err.message,
  });
};
