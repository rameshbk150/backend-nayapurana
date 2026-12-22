import { readFile, readdir } from "node:fs/promises";
import pool from "../src/config/db.js";

const directory = new URL("../database/migrations/", import.meta.url);
let connection;
try {
  connection = await pool.getConnection();
  const [[lock]] = await connection.execute("SELECT GET_LOCK('nayapurana_marketplace_migrations', 20) AS acquired");
  if (!lock.acquired) throw new Error("A marketplace migration is already running.");
  await connection.execute(`CREATE TABLE IF NOT EXISTS app_schema_migrations (
    filename VARCHAR(120) PRIMARY KEY, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`);
  const [applied] = await connection.execute("SELECT filename FROM app_schema_migrations");
  const done = new Set(applied.map(({ filename }) => filename));
  const files = (await readdir(directory)).filter((name) => /^\d{3}_.+\.sql$/.test(name) && Number(name.slice(0, 3)) >= 10).sort();
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = await readFile(new URL(file, directory), "utf8");
    for (const statement of sql.split(/;\s*(?:\r?\n|$)/).map((part) => part.trim()).filter(Boolean)) {
      await connection.query(statement);
    }
    await connection.execute("INSERT INTO app_schema_migrations (filename) VALUES (?)", [file]);
    console.log(`Applied ${file}`);
  }
  console.log("Marketplace migrations are up to date.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (connection) {
    await connection.execute("SELECT RELEASE_LOCK('nayapurana_marketplace_migrations')").catch(() => {});
    connection.release();
  }
  await pool.end();
}
