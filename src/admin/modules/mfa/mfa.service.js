const { authenticator } = require('otplib');
const { createCipheriv, createDecipheriv, randomBytes } = require('node:crypto');
const env = require('../../config/env');

function encryptionKey() {
  if (!/^[a-f\d]{64}$/i.test(env.mfaEncryptionKey || '')) {
    throw new Error('MFA_ENCRYPTION_KEY must contain 32 bytes encoded as hex');
  }
  return Buffer.from(env.mfaEncryptionKey, 'hex');
}

exports.generateSecret = () => authenticator.generateSecret(20);
exports.enrollmentUri = (staffCode, secret) => authenticator.keyuri(staffCode, 'NayaPurana', secret);

exports.encryptSecret = (secret) => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('hex'), cipher.getAuthTag().toString('hex'), encrypted.toString('hex')].join(':');
};

exports.decryptSecret = (stored) => {
  const [version, iv, tag, ciphertext] = stored.split(':');
  if (version !== 'v1') throw new Error('Unsupported MFA secret format');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'hex'));
  decipher.setAuthTag(Buffer.from(tag, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'hex')), decipher.final()]).toString('utf8');
};

exports.verify = (code, secret) => {
  const epoch = Date.now();
  const step = 30;
  const delta = authenticator.clone({ epoch, step, window: 1 }).checkDelta(code, secret);
  return delta === null ? null : Math.floor(epoch / (step * 1000)) + delta;
};
