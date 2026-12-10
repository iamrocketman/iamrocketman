import "server-only";
import { query, queryOne, tx, type Db, pool } from "./db";
import { ApiError } from "./errors";
import { GUEST_COOKIE, cookieValue, newToken, tokenHash } from "./auth";

// Guest (customer) accounts (backend/src/guest.rs). Separate tables and cookie from admin auth,
// so a guest session can never pass as an administrator. Sessions exist only for verified emails.

export const GUEST_SESSION_TTL_SECS = 30 * 24 * 3600;
export const VERIFY_TTL_SECS = 24 * 3600;
export const RESET_TTL_SECS = 3600;
export const MIN_PASSWORD = 10;

export type GuestUser = { id: string; email: string; name: string; phone: string; tokenHash: string };

/** The signed-in guest, if any (never throws for a missing or expired cookie). */
export async function optionalGuest(req: Request, db: Db = pool()): Promise<GuestUser | null> {
  const token = cookieValue(req.headers, GUEST_COOKIE);
  if (!token || token.length > 200) return null;
  const r = await queryOne<{ id: string; email: string; name: string; phone: string; token_hash: string }>(
    `UPDATE guest_sessions s SET last_seen_at = now()
       FROM guests g
      WHERE s.token_hash = $1 AND s.guest_id = g.id AND s.expires_at > now() AND g.email_verified_at IS NOT NULL
     RETURNING g.id, g.email, g.name, g.phone, s.token_hash`,
    [tokenHash(token)],
    db,
  );
  return r ? { id: r.id, email: r.email, name: r.name, phone: r.phone, tokenHash: r.token_hash } : null;
}

export async function requireGuest(req: Request): Promise<GuestUser> {
  const g = await optionalGuest(req);
  if (!g) throw ApiError.unauthorized();
  return g;
}

export async function createGuestSession(guestId: string, ip: string | null, ua: string | null): Promise<string> {
  const token = newToken();
  await query(
    "INSERT INTO guest_sessions (token_hash, guest_id, expires_at, ip, user_agent) VALUES ($1, $2, now() + make_interval(secs => $3), $4, $5)",
    [tokenHash(token), guestId, GUEST_SESSION_TTL_SECS, ip, ua ? [...ua].slice(0, 300).join("") : null],
  );
  return token;
}

/** Issue a single-use email token (VERIFY or RESET); earlier tokens of that purpose stop working. */
export async function issueToken(guestId: string, purpose: string, ttlSecs: number): Promise<string> {
  const token = newToken();
  await tx(async (c) => {
    await c.query("DELETE FROM guest_tokens WHERE guest_id = $1 AND purpose = $2", [guestId, purpose]);
    await c.query("INSERT INTO guest_tokens (token_hash, guest_id, purpose, expires_at) VALUES ($1, $2, $3, now() + make_interval(secs => $4))",
      [tokenHash(token), guestId, purpose, ttlSecs]);
  });
  return token;
}

/** The guest a still-valid token belongs to, without using it up. */
export async function peekToken(token: string, purpose: string): Promise<string | null> {
  if (!token || token.length > 200) return null;
  return (await queryOne<{ guest_id: string }>(
    "SELECT guest_id FROM guest_tokens WHERE token_hash = $1 AND purpose = $2 AND used_at IS NULL AND expires_at > now()",
    [tokenHash(token), purpose]))?.guest_id ?? null;
}

/** Mark a token used and return its guest, or null if unknown, used, expired or the wrong kind. */
export async function consumeToken(token: string, purpose: string): Promise<string | null> {
  if (!token || token.length > 200) return null;
  return (await queryOne<{ guest_id: string }>(
    `UPDATE guest_tokens SET used_at = now()
      WHERE token_hash = $1 AND purpose = $2 AND used_at IS NULL AND expires_at > now()
     RETURNING guest_id`,
    [tokenHash(token), purpose]))?.guest_id ?? null;
}
