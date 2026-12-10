import { query, queryOne } from "@/server/db";
import { ApiError } from "@/server/errors";
import { body, bytes, json, route, str } from "@/server/route";
import { SESSION_COOKIE, cookieHeader, createSession, dummyHash, verifyPassword } from "@/server/auth";
import { audit, clientIp, rateLimit, userAgent } from "@/server/security";
import { config } from "@/server/env";

const invalid = () => new ApiError(401, "INVALID_CREDENTIALS", "Incorrect email or password");

/** Sign in. Sets an HttpOnly session cookie. */
export const POST = route(async (req) => {
  const b = await body(req);
  const ip = clientIp(req.headers);
  const email = str(b, "email").trim().toLowerCase();
  const password = str(b, "password");
  if (bytes(email) > 200 || bytes(password) > 200) throw ApiError.unauthorized();
  // Brute-force protection: 10 attempts / 15 min per email and per IP.
  for (const key of [`login:email:${email}`, ...(ip ? [`login:ip:${ip}`] : [])]) {
    if (!(await rateLimit(key, 10, 900))) throw ApiError.tooMany("Too many sign-in attempts. Please wait 15 minutes.");
  }
  const row = await queryOne<{ id: string; email: string; name: string | null; role: string; password_hash: string; is_active: boolean }>(
    "SELECT id, email, name, role, password_hash, is_active FROM users WHERE email = $1",
    [email],
  );
  const ok = await verifyPassword(password, row?.password_hash ?? (await dummyHash()));
  if (!row || !ok) {
    await audit(null, "auth.login_failed", "User", null, { email }, ip);
    throw invalid();
  }
  if (!row.is_active) throw invalid();
  const token = await createSession(row.id, ip, userAgent(req.headers));
  await query("UPDATE users SET last_login_at = now() WHERE id = $1", [row.id]);
  await audit(row.id, "auth.login", "User", row.id, null, ip);
  return json(
    { id: row.id, email: row.email, name: row.name, role: row.role },
    { headers: { "set-cookie": cookieHeader(SESSION_COOKIE, token, config.sessionTtlSecs) } },
  );
});
