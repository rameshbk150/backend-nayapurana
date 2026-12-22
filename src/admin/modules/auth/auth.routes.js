const express = require('express');
const { rateLimit } = require('express-rate-limit');
const authenticate = require('../../middleware/authenticate');
const csrf = require('../../middleware/csrf');
const controller = require('./auth.controller');
const router = express.Router();

const limitLogins = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many sign-in attempts' },
});

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.use(csrf);
router.get('/login', (req, res) => res
  .set('Allow', 'POST')
  .status(405)
  .json({
    success: false,
    code: 'METHOD_NOT_ALLOWED',
    message: 'Use POST to sign in.',
  }));
router.post('/login', limitLogins, controller.login);
router.post('/setup-mfa', controller.setupMfa);
router.post('/verify-mfa', controller.verifyMfa);
router.post('/accept-invitation', controller.acceptInvitation);
router.get('/me', authenticate, controller.me);
router.post('/logout', controller.logout);
router.post('/logout-all', authenticate, controller.logoutAll);

module.exports = router;
