import { queryOne } from "@/server/db";
import { Errors } from "@/server/errors";
import { body, route, str, later } from "@/server/route";
import { clientIp, enforce } from "@/server/security";
import { email as vEmail } from "@/server/validate";
import { issueToken, RESET_TTL_SECS } from "@/server/guest";
import { accepted } from "@/server/account";
import { guestResetEmail } from "@/server/notify/templates";

/** Email a password-reset link (same answer whether or not the account exists). */
export const POST = route(async (req) => {
  const raw = str(await body(req), "email");
  const e = new Errors();
  const email = vEmail(e, "email", raw);
  e.finish();
  const ip = clientIp(req.headers);
  if (ip) await enforce(`guest:forgot:ip:${ip}`, 10, 3600, "Too many requests. Please try again later.");
  await enforce(`guest:mail:email:${email}`, 3, 3600, "We've already sent several emails to this address. Please check your inbox or try again later.");
  const row = await queryOne<{ id: string; name: string }>("SELECT id, name FROM guests WHERE email = $1", [email]);
  if (row) {
    const token = await issueToken(row.id, "RESET", RESET_TTL_SECS);
    later(() => guestResetEmail(email, row.name, token));
  }
  return accepted("If there's an account for that email, we've sent a link to reset the password.");
});
