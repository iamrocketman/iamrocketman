import { query } from "@/server/db";
import { route } from "@/server/route";
import { GUEST_COOKIE, clearCookie, cookieValue, tokenHash } from "@/server/auth";

export const POST = route(async (req) => {
  const tok = cookieValue(req.headers, GUEST_COOKIE);
  if (tok) await query("DELETE FROM guest_sessions WHERE token_hash = $1", [tokenHash(tok)]);
  return new Response(null, { status: 204, headers: { "set-cookie": clearCookie(GUEST_COOKIE) } });
});
