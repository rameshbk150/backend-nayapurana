import { z } from "zod";
import pool from "../src/config/db.js";

const account = z.string().trim().toLowerCase().email().max(254).safeParse(process.argv[2]);

try {
  if (!account.success || process.argv.length !== 3) {
    console.error("Usage: npm run admin:grant -- <existing customer email>");
    process.exitCode = 1;
  } else {
    const [result] = await pool.execute(
      "UPDATE users SET role = 'admin' WHERE email = ? AND role = 'customer' AND status = 'active'",
      [account.data]
    );

    if (result.affectedRows === 1) {
      console.log("Administrator role granted. Sign in again to review sellers.");
    } else {
      console.error("No active customer account matched that email.");
      process.exitCode = 1;
    }
  }
} catch (error) {
  console.error("Administrator role grant failed.", error.code || error.name);
  process.exitCode = 1;
} finally {
  await pool.end();
}
