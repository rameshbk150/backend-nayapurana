const db = require('../../config/db');
const ApiError = require('../../utils/ApiError');
const { randomToken } = require('../../utils/encryption');
const password = require('../../utils/password');
const { createSessionId, hashToken, isValidToken } = require('../../utils/session');
const { withTransaction } = require('../../utils/transaction');
const mfa = require('../mfa/mfa.service');
const model = require('./auth.model');
const loginAttempts = require('../security/login-attempts');
const settings = require('../settings/settings.service');
const { loginSchema, mfaCodeSchema } = require('./auth.validation');

const challengeTtl = 5 * 60;
const maxMfaAttempts = 5;
// Argon2id hash of a random value, used to keep unknown-account checks comparable.
const dummyHash = '$argon2id$v=19$m=65536,t=3,p=4$+nUE0NFBPgzsiZ72D35zyg$yTD/0Iz3C/490E7XFiBmwmZxwOGIYe3/+yZtzLsIRVI';

exports.challengeTtl = challengeTtl;

exports.login = async (body, ip) => {
  const input = loginSchema.safeParse(body);
  if (!input.success) throw new ApiError(400, 'A valid staff ID and password are required');

  const account = await model.findLoginAccount(input.data.staff_code);
  const matches = await password.verify(account?.password_hash || dummyHash, input.data.password);
  if (!account || !matches) {
    await loginAttempts.record(input.data.staff_code, 'password', 'failed', ip);
    throw new ApiError(401, 'The staff ID or password is incorrect');
  }

  return withTransaction(db, async (connection) => {
    const current = await model.lockAccount(connection, account.id);
    if (!current || current.password_hash !== account.password_hash) {
      throw new ApiError(401, 'The staff ID or password is incorrect');
    }
    const token = randomToken();
    await model.createChallenge(connection, current, createSessionId(), hashToken(token), challengeTtl);
    return { token, setupRequired: !current.mfa_enabled };
  });
};

function withChallenge(token, work) {
  if (!isValidToken(token)) throw new ApiError(401, 'MFA challenge is missing or expired');
  return withTransaction(db, async (connection) => {
    const { account, challenge } = await model.lockChallenge(connection, hashToken(token));
    if (!challenge) throw new ApiError(401, 'MFA challenge is missing or expired');
    if (challenge.attempts >= maxMfaAttempts) throw new ApiError(429, 'Too many MFA attempts. Sign in again.');
    return work(connection, account, challenge);
  });
}

exports.setupMfa = (token) => withChallenge(token, async (connection, account) => {
  if (account.mfa_enabled) throw new ApiError(403, 'MFA is already enrolled');

  let secret;
  if (account.mfa_secret_encrypted) {
    secret = mfa.decryptSecret(account.mfa_secret_encrypted);
  } else {
    secret = mfa.generateSecret();
    await model.storeEnrollmentSecret(connection, account.id, mfa.encryptSecret(secret));
  }
  return mfa.enrollmentUri(account.staff_code, secret);
});

exports.verifyMfa = async (challengeToken, body, { ip, userAgent }) => {
  const submittedCode = typeof body === 'string' || typeof body === 'number' ? String(body) : body?.code;
  const input = mfaCodeSchema.safeParse(submittedCode);
  if (!input.success) throw new ApiError(400, 'A six-digit authenticator code is required');

  const session = await withChallenge(challengeToken, async (connection, account, challenge) => {
    if (!account.mfa_secret_encrypted) throw new ApiError(403, 'Set up your authenticator first');
    const step = mfa.verify(input.data, mfa.decryptSecret(account.mfa_secret_encrypted));
    if (step === null || (account.mfa_last_step !== null && step <= account.mfa_last_step)) {
      await model.recordChallengeFailure(connection, challenge.id);
      await loginAttempts.record(account.staff_code, 'mfa', 'failed', ip, connection);
      return null;
    }

    const sessionToken = randomToken();
    const { session_hours } = await settings.read(connection);
    const ttl = session_hours * 60 * 60;
    await model.completeChallenge(connection, account, challenge.id, step, {
      id: createSessionId(), tokenHash: hashToken(sessionToken), ip, userAgent, ttl,
    });
    await loginAttempts.record(account.staff_code, 'mfa', 'success', ip, connection);
    return { token: sessionToken, ttl };
  });
  if (!session) throw new ApiError(401, 'The authenticator code is incorrect or has already been used');
  return session;
};

exports.readSession = (token) => isValidToken(token) ? model.findSession(hashToken(token)) : null;

exports.logout = (token) => {
  if (isValidToken(token)) return model.revokeSession(hashToken(token));
};

exports.logoutAll = (staffId) => model.revokeAllSessions(staffId);
