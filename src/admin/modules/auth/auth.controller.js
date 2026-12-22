const service = require('./auth.service');
const invitations = require('../staff/invitations.service');
const { options } = require('../../utils/cookies');
const { challengeCookie, sessionCookie } = require('../../utils/session');
const { readToken } = require('../../middleware/authenticate');

exports.login = async (req, res) => {
  const { token, setupRequired } = await service.login(req.body, req.ip);
  res.cookie(challengeCookie, token, options({ maxAge: service.challengeTtl * 1000 }));
  res.json({ success: true, mfaRequired: true, setupRequired });
};

exports.setupMfa = async (req, res) => {
  const uri = await service.setupMfa(req.cookies[challengeCookie]);
  res.json({ success: true, otpauth_uri: uri });
};

exports.verifyMfa = async (req, res) => {
  const { token, ttl } = await service.verifyMfa(req.cookies[challengeCookie], req.body, {
    ip: req.ip,
    userAgent: req.get('user-agent')?.slice(0, 500) || null,
  });
  res.clearCookie(challengeCookie, options());
  res.cookie(sessionCookie, token, options({ maxAge: ttl * 1000 }));
  res.json({ success: true });
};

exports.acceptInvitation = async (req, res) => {
  const staffCode = await invitations.accept(req);
  res.json({ success: true, staff_code: staffCode });
};

exports.me = (req, res) => res.json({ success: true, staff: req.admin });

function clearCookies(res) {
  res.clearCookie(sessionCookie, options());
  res.clearCookie(challengeCookie, options());
  res.json({ success: true });
}

exports.logout = async (req, res) => {
  await service.logout(readToken(req));
  clearCookies(res);
};

exports.logoutAll = async (req, res) => {
  await service.logoutAll(req.admin.id);
  clearCookies(res);
};
