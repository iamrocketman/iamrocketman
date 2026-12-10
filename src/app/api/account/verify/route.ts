import { queryOne } from "@/server/db";
import { ApiError } from "@/server/errors";
import { body, bytes, later, route, str } from "@/server/route";
import { audit, clientIp, enforce, userAgent } from "@/server/security";
import { verifyPassword } from "@/server/auth";
import { consumeToken, createGuestSession, peekToken } from "@/server/guest";
import { invalidLink, signedIn } from "@/server/account";
import { guestWelcome } from "@/server/notify/templates";

/** Confirm the email address from the link (with the account password), and sign in. */
export const POST = route(async (req) => {
  const b = await body(req);
  const [rawToken, pw] = [str(b, "token"), str(b, "password")];
  const ip = clientIp(req.headers);
  if (ip) await enforce(`guest:verify:ip:${ip}`, 20, 900, "Too many attempts. Please wait 15 minutes.");
  const token = rawToken.trim();
  const id = await peekToken(token, "VERIFY");
  if (!id) throw invalidLink();
  await enforce(`guest:verify:guest:${id}`, 10, 900, "Too many attempts. Please wait 15 minutes.");
  const { password_hash } = (await queryOne<{ password_hash: string }>("SELECT password_hash FROM guests WHERE id = $1", [id]))!;
  if (bytes(pw) > 200 || !(await verifyPassword(pw, password_hash)))
    throw new ApiError(401, "INVALID_CREDENTIALS",
      "That isn't the password chosen for this account. If you didn't sign up yourself, or forgot it, reset the password instead.").withField("password");
  // Only now use up the link (guarded against double use).
  if ((await consumeToken(token, "VERIFY")) !== id) throw invalidLink();
  const g = (await queryOne<{ email: string; name: string; first: boolean }>(
    `UPDATE guests SET email_verified_at = COALESCE(email_verified_at, now()), last_login_at = now() WHERE id = $1
     RETURNING email, name, (email_verified_at = now()) AS first`, [id]))!;
  if (g.first) later(() => guestWelcome(g.email, g.name));
  const session = await createGuestSession(id, ip, userAgent(req.headers));
  await audit(null, "guest.verified", "Guest", id, null, ip);
  return signedIn(session, id);
});
