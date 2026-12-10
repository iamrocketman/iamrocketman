import "server-only";
import { query, type Db, pool } from "./db";
import { ApiError } from "./errors";
import { config } from "./env";

/** Fixed-window counter in Postgres (holds across instances). True when the request is allowed. */
export async function rateLimit(key: string, limit: number, windowSecs: number, db: Db = pool()): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000);
  const windowStart = new Date((now - (((now % windowSecs) + windowSecs) % windowSecs)) * 1000);
  const rows = await query<{ count: number }>(
    `INSERT INTO rate_limits (key, window_start, count) VALUES ($1, $2, 1)
     ON CONFLICT (key, window_start) DO UPDATE SET count = rate_limits.count + 1
     RETURNING count`,
    [key, windowStart],
    db,
  );
  return rows[0].count <= limit;
}

export async function enforce(key: string, limit: number, windowSecs: number, msg: string, db?: Db) {
  if (!(await rateLimit(key, limit, windowSecs, db))) throw ApiError.tooMany(msg);
}

/** Visitor IP from the configured proxy header (leftmost entry), or null when not configured. */
export function clientIp(headers: Headers): string | null {
  const h = config.clientIpHeader;
  if (!h) return null;
  const first = headers.get(h)?.split(",")[0]?.trim().slice(0, 64);
  return first || null;
}

export function userAgent(headers: Headers): string | null {
  return headers.get("user-agent");
}

/**
 * CSRF defence for cookie-authenticated, state-changing requests: a browser Origin must be
 * allow-listed; without Origin, reject only explicit cross-site fetches. Same rules as the Rust API.
 */
export function csrfCheck(req: Request) {
  const m = req.method.toUpperCase();
  if (m === "GET" || m === "HEAD" || m === "OPTIONS") return;
  const origin = req.headers.get("origin");
  const fetchSite = req.headers.get("sec-fetch-site");
  let ok: boolean;
  if (origin === "null") ok = false;
  else if (origin) ok = config.allowedOrigins.includes(origin.replace(/\/+$/, "")) || sameHost(req, origin);
  else ok = fetchSite !== "cross-site";
  if (!ok) throw ApiError.forbidden("Cross-site request blocked");
}

/** The request's own host (e.g. a Vercel preview URL) is always first-party. */
function sameHost(req: Request, origin: string) {
  try {
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    return !!host && new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function audit(
  userId: string | null,
  action: string,
  entityType: string,
  entityId: string | null,
  details: unknown,
  ip: string | null,
  db: Db = pool(),
) {
  try {
    await query("INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details, ip) VALUES ($1,$2,$3,$4,$5,$6)", [
      userId,
      action,
      entityType,
      entityId,
      details === undefined || details === null ? null : JSON.stringify(details),
      ip,
    ], db);
  } catch (e) {
    console.error("audit log write failed:", action, e instanceof Error ? e.message : e);
  }
}
