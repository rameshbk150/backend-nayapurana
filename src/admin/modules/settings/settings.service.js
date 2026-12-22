const db = require('../../config/db');

const defaults = { console_name: 'NayaPurana', session_hours: 8, invitation_hours: 48 };

exports.read = async (connection = db) => {
  const [[settings]] = await connection.execute(
    'SELECT console_name, session_hours, invitation_hours FROM admin_settings WHERE id = 1',
  );
  return settings || defaults;
};
