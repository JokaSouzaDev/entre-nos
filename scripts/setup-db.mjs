import { readFile } from "node:fs/promises";
import { Client } from "pg";

const connectionString = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
if (!connectionString) throw new Error("Configure DATABASE_URL no ambiente do servidor.");
const adminKey = process.env.CINEMA_ADMIN_KEY;
if (!adminKey || adminKey.length < 16) throw new Error("Defina CINEMA_ADMIN_KEY com pelo menos 16 caracteres.");

const sql = await readFile(new URL("../db/init.sql", import.meta.url), "utf8");
const client = new Client({ connectionString, connectionTimeoutMillis: 10_000 });
try {
  await client.connect();
  await client.query("BEGIN");
  await client.query("SELECT pg_advisory_xact_lock(624190284)");
  await client.query(sql);
  await client.query("COMMIT");
  console.log("Banco do cinema preparado.");
} finally {
  await client.end();
}
