import { queryOne } from "@/server/db";
import { Errors } from "@/server/errors";
import { body, route, str, later } from "@/server/route";
import { enforce } from "@/server/security";
import { email as vEmail } from "@/server/validate";
import { issueToken, VERIFY_TTL_SECS } from "@/server/guest";
import { accepted } from "@/server/account";
import { guestVerifyEmail } from "@/server/notify/templates";

/** Send a new verification link (same answer whether or not the account exists). */
export const POST = route(async (req) => {
  const raw = str(await body(req), "email");
  const e = new Errors();
  const email = vEmail(e, "email", raw);
  e.finish();
  await enforce(`guest:mail:email:${email}`, 3, 3600, "We've already sent several emails to this address. Please check your inbox or try again later.");
  const row = await queryOne<{ id: string; name: string }>("SELECT id, name FROM guests WHERE email = $1 AND email_verified_at IS NULL", [email]);
  if (row) {
    const token = await issueToken(row.id, "VERIFY", VERIFY_TTL_SECS);
    later(() => guestVerifyEmail(email, row.name, token));
  }
  return accepted("If that account is waiting for confirmation, we've sent a new link.");
});
