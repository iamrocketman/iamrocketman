import { query, queryOne } from "@/server/db";
import { Errors } from "@/server/errors";
import { body, optStr, route, str, later } from "@/server/route";
import { audit, clientIp, enforce } from "@/server/security";
import { email as vEmail, phone as vPhone, text } from "@/server/validate";
import { hashPassword } from "@/server/auth";
import { issueToken, phoneTaken, VERIFY_TTL_SECS } from "@/server/guest";
import { accepted, password } from "@/server/account";
import { guestAlreadyRegistered, guestPhoneInUse, guestVerifyEmail } from "@/server/notify/templates";

/** Create an account. Always answers the same way (no account enumeration). */
export const POST = route(async (req) => {
  const b = await body(req);
  const [rawName, rawEmail, rawPhone, pw] = [str(b, "name"), str(b, "email"), optStr(b, "phone"), str(b, "password")];
  const ip = clientIp(req.headers);
  if (ip) await enforce(`guest:signup:ip:${ip}`, 10, 3600, "Too many sign-ups from your network. Please try again later.");
  const e = new Errors();
  const name = text(e, "name", rawName, 2, 120);
  const email = vEmail(e, "email", rawEmail);
  const phone = vPhone(e, "phone", rawPhone);
  password(e, "password", pw);
  e.finish();
  await enforce(`guest:signup:email:${email}`, 3, 3600, "We've already sent several emails to this address. Please check your inbox or try again later.");
  const hash = await hashPassword(pw);
  const existing = await queryOne<{ id: string; name: string; verified: boolean }>(
    "SELECT id, name, email_verified_at IS NOT NULL AS verified FROM guests WHERE email = $1", [email]);
  if (existing?.verified) {
    later(() => guestAlreadyRegistered(email));
  } else if (await phoneTaken(phone, null)) {
    // Said by email, not on the page, so the form can't be used to look up whose number is registered.
    later(() => guestPhoneInUse(email));
  } else if (existing) {
    // Nobody has proved they own this address yet: the latest sign-up wins.
    await query("UPDATE guests SET name = $2, phone = $3, password_hash = $4, updated_at = now() WHERE id = $1", [existing.id, name, phone, hash]);
    const token = await issueToken(existing.id, "VERIFY", VERIFY_TTL_SECS);
    later(() => guestVerifyEmail(email, name, token));
  } else {
    const { id } = (await queryOne<{ id: string }>(
      `INSERT INTO guests (email, name, phone, password_hash) VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO UPDATE SET updated_at = now() RETURNING id`, [email, name, phone, hash]))!;
    const token = await issueToken(id, "VERIFY", VERIFY_TTL_SECS);
    await audit(null, "guest.signup", "Guest", id, null, ip);
    later(() => guestVerifyEmail(email, name, token));
  }
  return accepted("Check your email for a link to confirm your address.");
});
