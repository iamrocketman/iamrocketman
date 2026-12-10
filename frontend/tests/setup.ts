import { execFileSync } from "node:child_process";
import path from "node:path";
import pg from "pg";

/** Recreate the test database from the migrations before the test run. */
export default async function setup() {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "postgres://islamstay:islamstay@127.0.0.1:54329/lakeview_test");
  const name = url.pathname.slice(1);
  if (!/^[a-z0-9_]*test[a-z0-9_]*$/.test(name)) throw new Error(`refusing to reset "${name}": test database names must contain "test"`);
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const c = new pg.Client({ connectionString: admin.toString() });
  await c.connect();
  await c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await c.query(`CREATE DATABASE ${name}`);
  await c.end();
  execFileSync(process.execPath, [path.join(import.meta.dirname, "..", "scripts", "migrate.mjs")], {
    env: { ...process.env, DATABASE_URL: url.toString() },
    stdio: "ignore",
  });
}
