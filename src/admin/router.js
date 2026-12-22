const express = require('express');
const cors = require('cors');
const { adminOrigins } = require('./config/env');
const routes = require('./routes');
const rateLimit = require('./middleware/rateLimit');
const errorHandler = require('./middleware/errorHandler');
const ApiError = require('./utils/ApiError');

const router = express.Router();

router.use(cors({
  origin: (origin, callback) => callback(null, adminOrigins.includes(origin)),
  credentials: true,
  methods: ['GET', 'HEAD', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Accept', 'Authorization', 'Content-Type', 'X-CSRF-Token', 'X-Admin-Request'],
}));

// The admin UI can send its authenticator code as a JSON scalar.
router.post('/auth/verify-mfa', express.json({ limit: '1kb', strict: false }));
router.use(express.json({ limit: '1mb' }));
router.use(express.urlencoded({ extended: false }));
router.use(rateLimit);
router.use(routes);
router.use((req, res, next) => next(new ApiError(404, 'API route not found.')));
router.use(errorHandler);

module.exports = router;
