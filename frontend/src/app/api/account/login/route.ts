import { query, queryOne } from "@/server/db";
import { ApiError } from "@/server/errors";
import { body, bytes, route, str } from "@/server/route";
import { clientIp, enforce, userAgent } from "@/server/security";
import { dummyHash, verifyPassword } from "@/server/auth";
import { createGuestSession } from "@/server/guest";
import { signedIn } from "@/server/account";

/** Sign in. Sets an HttpOnly guest session cookie (30 days). */
export const POST = route(async (req) => {
  const b = await body(req);
  const email = str(b, "email").trim().toLowerCase();
  const pw = str(b, "password");
  const ip = clientIp(req.headers);
  const bad = () => new ApiError(401, "INVALID_CREDENTIALS", "Incorrect email or password");
  if (bytes(email) > 200 || bytes(pw) > 200) throw bad();
  for (const key of [`guest:login:email:${email}`, ...(ip ? [`guest:login:ip:${ip}`] : [])])
    await enforce(key, 10, 900, "Too many sign-in attempts. Please wait 15 minutes.");
  const row = await queryOne<{ id: string; password_hash: string; verified: boolean }>(
    "SELECT id, password_hash, email_verified_at IS NOT NULL AS verified FROM guests WHERE email = $1", [email]);
  const ok = await verifyPassword(pw, row?.password_hash ?? (await dummyHash()));
  if (!row || !ok) throw bad();
  if (!row.verified) throw new ApiError(403, "EMAIL_NOT_VERIFIED", "Please confirm your email first. We can send you a new link.");
  const token = await createGuestSession(row.id, ip, userAgent(req.headers));
  await query("UPDATE guests SET last_login_at = now() WHERE id = $1", [row.id]);
  return signedIn(token, row.id);
});
