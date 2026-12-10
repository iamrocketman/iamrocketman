import { query } from "@/server/db";
import { route } from "@/server/route";
import { SESSION_COOKIE, clearCookie, cookieValue, tokenHash } from "@/server/auth";

export const POST = route(async (req) => {
  const tok = cookieValue(req.headers, SESSION_COOKIE);
  if (tok) await query("DELETE FROM sessions WHERE token_hash = $1", [tokenHash(tok)]);
  return new Response(null, { status: 204, headers: { "set-cookie": clearCookie(SESSION_COOKIE) } });
});
