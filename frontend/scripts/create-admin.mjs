// Create an administrator, or reset an existing one's password (which signs them out everywhere).
// Usage: ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='at least 12 characters' npm run create-admin
// The password is hashed exactly like sign-in expects (Argon2id, m=19456, t=2, p=1).
import pg from "pg";
import { hash } from "@node-rs/argon2";

const url = process.env.DATABASE_URL;
const email = (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD ?? "";
if (!url) fail("DATABASE_URL is not set");
if (!email.includes("@")) fail("set ADMIN_EMAIL");
if ([...password].length < 12) fail("set ADMIN_PASSWORD (min 12 characters)");

const h = await hash(password, { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 });
const db = new pg.Client({ connectionString: url });
await db.connect();
try {
  const { rows } = await db.query(
    `INSERT INTO users (email, name, password_hash, role) VALUES ($1, 'Administrator', $2, 'ADMIN')
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, is_active = TRUE
     RETURNING id, (xmax = 0) AS created`,
    [email, h],
  );
  if (!rows[0].created) await db.query("DELETE FROM sessions WHERE user_id = $1", [rows[0].id]);
  console.log(`admin ${email} ${rows[0].created ? "created" : "password reset (sessions revoked)"}`);
} finally {
  await db.end();
}

function fail(msg) {
  console.error(msg);
  process.exit(1);
}
