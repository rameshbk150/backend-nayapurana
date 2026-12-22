const crypto = require('crypto');

exports.randomBytes = (size = 32) => crypto.randomBytes(size);
exports.randomToken = (size = 32) => crypto.randomBytes(size).toString('hex');
