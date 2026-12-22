const db = require('../../config/db');

exports.record = (staffCode, stage, outcome, ip, connection = db) => connection.execute(
  'INSERT INTO staff_login_attempts (staff_code, stage, outcome, ip_address) VALUES (?, ?, ?, ?)',
  [staffCode, stage, outcome, ip || null],
);
