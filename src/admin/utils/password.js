const argon2 = require('argon2');

exports.hash = (password) => argon2.hash(password);
exports.verify = (hash, password) => argon2.verify(hash, password);
