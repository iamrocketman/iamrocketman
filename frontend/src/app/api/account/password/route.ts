import { queryOne, tx } from "@/server/db";
import { ApiError, Errors } from "@/server/errors";
import { body, route, str } from "@/server/route";
import { hashPassword, verifyPassword } from "@/server/auth";
import { requireGuest } from "@/server/guest";
import { password } from "@/server/account";

/** Change password; signs out all other sessions. */
export const POST = route(async (req) => {
  const g = await requireGuest(req);
  const b = await body(req);
  const [current, next] = [str(b, "currentPassword"), str(b, "newPassword")];
  const e = new Errors();
  password(e, "newPassword", next);
  e.finish();
  const { password_hash } = (await queryOne<{ password_hash: string }>("SELECT password_hash FROM guests WHERE id = $1", [g.id]))!;
  if (!(await verifyPassword(current, password_hash)))
    throw new ApiError(422, "VALIDATION_FAILED", "Current password is incorrect").withField("currentPassword");
  const h = await hashPassword(next);
  await tx(async (c) => {
    await c.query("UPDATE guests SET password_hash = $2, updated_at = now() WHERE id = $1", [g.id, h]);
    await c.query("DELETE FROM guest_sessions WHERE guest_id = $1 AND token_hash <> $2", [g.id, g.tokenHash]);
  });
  return new Response(null, { status: 204 });
});
