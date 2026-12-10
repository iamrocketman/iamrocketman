import "server-only";
import { Pool, types, type PoolClient, type QueryResultRow } from "pg";
import { config } from "./env";

// Postgres types → JS: keep DATE as the plain "YYYY-MM-DD" string (never shift by timezone),
// BIGINT/NUMERIC as numbers (all our money values are whole taka well inside 2^53).
types.setTypeParser(types.builtins.DATE, (v) => v);
types.setTypeParser(types.builtins.INT8, (v) => Number(v));
types.setTypeParser(types.builtins.NUMERIC, (v) => Number(v));

declare global {
  var __lakeviewPool: Pool | undefined;
}

/**
 * One small pool per server instance (Vercel functions reuse instances). Use the Neon *pooled*
 * connection string in production; nothing here relies on session state between queries.
 */
export function pool(): Pool {
  if (!globalThis.__lakeviewPool) {
    if (!config.databaseUrl) throw new Error("DATABASE_URL is not set");
    globalThis.__lakeviewPool = new Pool({
      connectionString: config.databaseUrl,
      max: Number(process.env.DB_MAX_CONNECTIONS) || 5,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
    });
  }
  return globalThis.__lakeviewPool;
}

export type Db = Pool | PoolClient;

export async function query<T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = [], db: Db = pool()): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows;
}

export async function queryOne<T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = [], db: Db = pool()): Promise<T | null> {
  return (await db.query<T>(sql, params)).rows[0] ?? null;
}

/** Run `fn` in a transaction; rolls back on any thrown error. */
export async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool().connect();
  try {
    await c.query("BEGIN");
    const out = await fn(c);
    await c.query("COMMIT");
    return out;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
