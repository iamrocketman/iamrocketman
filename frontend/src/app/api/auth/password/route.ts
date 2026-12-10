import { queryOne, tx } from "@/server/db";
import { ApiError } from "@/server/errors";
import { body, bytes, chars, route, str } from "@/server/route";
import { hashPassword, requireAdmin, verifyPassword } from "@/server/auth";
import { audit } from "@/server/security";

/** Change own password; signs out all other sessions. */
export const POST = route(async (req) => {
  const user = await requireAdmin(req);
  const b = await body(req);
  const current = str(b, "currentPassword");
  const next = str(b, "newPassword");
  if (chars(next) < 12 || bytes(next) > 200)
    throw new ApiError(422, "VALIDATION_FAILED", "New password must be at least 12 characters").withField("newPassword");
  const row = await queryOne<{ password_hash: string }>("SELECT password_hash FROM users WHERE id = $1", [user.id]);
  if (!(await verifyPassword(current, row!.password_hash)))
    throw new ApiError(422, "VALIDATION_FAILED", "Current password is incorrect").withField("currentPassword");
  const h = await hashPassword(next);
  await tx(async (c) => {
    await c.query("UPDATE users SET password_hash = $2 WHERE id = $1", [user.id, h]);
    await c.query("DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2", [user.id, user.tokenHash]);
  });
  await audit(user.id, "auth.password_changed", "User", user.id, null, null);
  return new Response(null, { status: 204 });
});
