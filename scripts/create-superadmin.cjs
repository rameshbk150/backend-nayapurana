const { input, password } = require('@inquirer/prompts');
const db = require('../src/admin/config/db');
const { randomToken } = require('../src/admin/utils/encryption');
const { hash } = require('../src/admin/utils/password');

async function main() {
  const email = await input({
    message: 'Superadmin email:',
    validate: (value) => (value.trim().length <= 254 && /^\S+@\S+\.\S+$/.test(value.trim())) || 'Enter a valid email',
  });
  const name = await input({
    message: 'Superadmin name:',
    validate: (value) => (value.trim().length > 0 && value.trim().length <= 100) || 'Enter a name of up to 100 characters',
  });
  const plainPassword = await password({
    message: 'Superadmin password:',
    validate: (value) => (value.length >= 12 && value.length <= 128) || 'Enter a password of 12 to 128 characters',
  });
  await password({
    message: 'Confirm password:',
    validate: (value) => value === plainPassword || 'Passwords must match',
  });

  const staffCode = `SA-${randomToken(6).toUpperCase()}`;
  const [result] = await db.execute(
    `INSERT INTO staff_accounts (staff_code, name, email, password_hash, role_id, status)
     SELECT ?, ?, ?, ?, id, 'active' FROM staff_roles WHERE role_key = 'super_admin'`,
    [staffCode, name.trim(), email.trim(), await hash(plainPassword)],
  );
  if (!result.affectedRows) throw new Error('The database is missing the super_admin staff role');

  console.log(`Superadmin created. Staff ID: ${staffCode}`);
}

main()
  .catch((error) => {
    if (error.name === 'ExitPromptError') return;
    console.error(error.code || error.message);
    process.exitCode = 1;
  })
  .finally(() => db.end());
  
