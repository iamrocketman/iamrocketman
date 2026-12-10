// Apply database migrations (db/migrations/NNNN_name.sql) in order, each in a transaction.
// Records them in _sqlx_migrations (sqlx's format: SHA-384 checksum; the API was once Rust), so a
// database set up by either one works with the other.
//
//   DATABASE_URL=postgres://... node scripts/migrate.mjs
import { readdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import pg from "pg";

const dir = path.join(import.meta.dirname, "..", "db", "migrations");
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}

const files = readdirSync(dir).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
const c = new pg.Client({ connectionString: url });
await c.connect();
try {
  // One runner at a time (session lock; this script uses a single connection).
  await c.query("SELECT pg_advisory_lock(7351962430117)");
  await c.query(`CREATE TABLE IF NOT EXISTS _sqlx_migrations (
      version BIGINT PRIMARY KEY, description TEXT NOT NULL, installed_on TIMESTAMPTZ NOT NULL DEFAULT now(),
      success BOOLEAN NOT NULL, checksum BYTEA NOT NULL, execution_time BIGINT NOT NULL)`);
  const done = new Map((await c.query("SELECT version, checksum, success FROM _sqlx_migrations")).rows.map((r) => [Number(r.version), r]));
  let applied = 0;
  for (const f of files) {
    const version = Number(f.split("_")[0]);
    const description = f.replace(/^\d+_/, "").replace(/\.sql$/, "").replaceAll("_", " ");
    const sql = readFileSync(path.join(dir, f), "utf8");
    const checksum = createHash("sha384").update(sql).digest();
    const prev = done.get(version);
    if (prev) {
      if (!prev.success) throw new Error(`migration ${version} failed earlier; fix the database by hand`);
      if (!Buffer.from(prev.checksum).equals(checksum)) throw new Error(`migration ${version} (${f}) was changed after it was applied`);
      continue;
    }
    const t0 = process.hrtime.bigint();
    await c.query("BEGIN");
    try {
      await c.query(sql);
      await c.query("INSERT INTO _sqlx_migrations (version, description, success, checksum, execution_time) VALUES ($1, $2, true, $3, $4)", [
        version, description, checksum, Number(process.hrtime.bigint() - t0),
      ]);
      await c.query("COMMIT");
    } catch (e) {
      await c.query("ROLLBACK");
      throw new Error(`migration ${f} failed: ${e.message}`);
    }
    console.log(`applied ${f}`);
    applied++;
  }
  console.log(applied ? `${applied} migration(s) applied` : "database is up to date");
} finally {
  await c.end();
}
