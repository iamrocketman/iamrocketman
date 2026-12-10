import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import { queryOne, query, type Db, pool } from "./db";
import { ApiError } from "./errors";
import { config } from "./env";

// Same primitives as backend/src/auth.rs, so sessions and password hashes are shared:
// Argon2id (m=19456, t=2, p=1 — the argon2 crate's defaults), 32 random bytes base64url tokens,
// only SHA-256(token) stored.
export const SESSION_COOKIE = "lakeviewstay_session";
export const GUEST_COOKIE = "lakeviewstay_guest";

// algorithm 2 = Argon2id (a const enum in the package typings, which isolatedModules cannot import)
const ARGON = { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON);
}

export async function verifyPassword(password: string, phc: string): Promise<boolean> {
  try {
    return await verify(phc, password);
  } catch {
    return false;
  }
}

let dummy: Promise<string> | null = null;
/** Hash used when the email doesn't exist, to keep response timing similar. */
export function dummyHash(): Promise<string> {
  return (dummy ??= hashPassword("timing-equaliser-not-a-password"));
}

export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function cookieHeader(name: string, token: string, maxAgeSecs: number): string {
  return `${name}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSecs}${config.cookieSecure ? "; Secure" : ""}`;
}

export function clearCookie(name: string): string {
  return cookieHeader(name, "", 0);
}

/** Value of a cookie from the Cookie header (first non-empty match). */
export function cookieValue(headers: Headers, name: string): string | null {
  for (const part of (headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) {
      const v = part.slice(i + 1).trim();
      if (v) return v;
    }
  }
  return null;
}

export type AdminUser = { id: string; email: string; name: string | null; role: "ADMIN" | "STAFF" | string; tokenHash: string };

export function requireAdminRole(u: AdminUser) {
  if (u.role !== "ADMIN") throw ApiError.forbidden("Only administrators can do that");
}

export async function userFromToken(token: string, db: Db = pool()): Promise<AdminUser | null> {
  const r = await queryOne<{ id: string; email: string; name: string | null; role: string; token_hash: string }>(
    `UPDATE sessions s SET last_seen_at = now()
       FROM users u
      WHERE s.token_hash = $1 AND s.user_id = u.id AND s.expires_at > now() AND u.is_active
     RETURNING u.id, u.email, u.name, u.role, s.token_hash`,
    [tokenHash(token)],
    db,
  );
  return r ? { id: r.id, email: r.email, name: r.name, role: r.role, tokenHash: r.token_hash } : null;
}

/** The signed-in administrator or staff member; throws 401 otherwise. */
export async function requireAdmin(req: Request): Promise<AdminUser> {
  const auth = req.headers.get("authorization");
  const token = cookieValue(req.headers, SESSION_COOKIE) ?? (auth?.startsWith("Bearer ") ? auth.slice(7) : null);
  if (!token || token.length > 200) throw ApiError.unauthorized();
  const u = await userFromToken(token);
  if (!u) throw ApiError.unauthorized();
  return u;
}

export async function createSession(userId: string, ip: string | null, ua: string | null, db: Db = pool()): Promise<string> {
  const token = newToken();
  await query(
    "INSERT INTO sessions (token_hash, user_id, expires_at, ip, user_agent) VALUES ($1, $2, now() + make_interval(secs => $3), $4, $5)",
    [tokenHash(token), userId, config.sessionTtlSecs, ip, ua ? [...ua].slice(0, 300).join("") : null],
    db,
  );
  return token;
}

/** Create or reset an administrator (script `create-admin`). Returns true when created. */
export async function upsertAdmin(email: string, password: string, name: string | null, db: Db = pool()): Promise<boolean> {
  const e = email.trim().toLowerCase();
  if ([...password].length < 12) throw new Error("password must be at least 12 characters");
  if (!e.includes("@")) throw new Error("invalid email");
  const h = await hashPassword(password);
  const r = await queryOne<{ created: boolean }>(
    `INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, 'ADMIN')
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, is_active = TRUE
     RETURNING (xmax = 0) AS created`,
    [e, name, h],
    db,
  );
  if (!r!.created) await query("DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = $1)", [e], db);
  return r!.created;
}
