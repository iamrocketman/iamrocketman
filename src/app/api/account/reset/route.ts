import { queryOne, tx } from "@/server/db";
import { Errors } from "@/server/errors";
import { body, route, str } from "@/server/route";
import { audit, clientIp, userAgent } from "@/server/security";
import { hashPassword } from "@/server/auth";
import { consumeToken, createGuestSession, phoneTakenLocked } from "@/server/guest";
import { invalidLink, password, signedIn } from "@/server/account";

/** Set a new password from a reset link. Signs out every other session, then signs in. */
export const POST = route(async (req) => {
  const b = await body(req);
  const [rawToken, pw] = [str(b, "token"), str(b, "password")];
  const e = new Errors();
  password(e, "password", pw);
  e.finish();
  const id = await consumeToken(rawToken.trim(), "RESET");
  if (!id) throw invalidLink();
  const hash = await hashPassword(pw);
  await tx(async (c) => {
    // An account confirmed this way may hold a number that somebody else typed: if it is in use, it goes.
    const { phone } = (await queryOne<{ phone: string }>("SELECT phone FROM guests WHERE id = $1", [id], c))!;
    if (phone && (await phoneTakenLocked(phone, id, c))) await c.query("UPDATE guests SET phone = '' WHERE id = $1", [id]);
    // Clicking the emailed link also proves ownership of the address.
    await c.query("UPDATE guests SET password_hash = $2, email_verified_at = COALESCE(email_verified_at, now()), updated_at = now() WHERE id = $1", [id, hash]);
    await c.query("DELETE FROM guest_sessions WHERE guest_id = $1", [id]);
    await c.query("DELETE FROM guest_tokens WHERE guest_id = $1 AND purpose = 'RESET'", [id]);
  });
  const ip = clientIp(req.headers);
  await audit(null, "guest.password_reset", "Guest", id, null, ip);
  return signedIn(await createGuestSession(id, ip, userAgent(req.headers)), id);
});
