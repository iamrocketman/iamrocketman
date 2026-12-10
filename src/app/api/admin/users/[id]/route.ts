import { tx } from "@/server/db";
import { ApiError } from "@/server/errors";
import { body, route, uuid } from "@/server/route";
import { requireAdmin, requireAdminRole } from "@/server/auth";
import { audit } from "@/server/security";

export const PATCH = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  requireAdminRole(u);
  const id = uuid(p.id);
  const b = (await body<Record<string, unknown>>(req)) ?? {};
  const isActive = b.isActive ?? null, role = b.role ?? null;
  if (isActive !== null && typeof isActive !== "boolean") throw ApiError.badRequest("Invalid request body: invalid field `isActive`");
  if (role !== null && typeof role !== "string") throw ApiError.badRequest("Invalid request body: invalid field `role`");
  if (id === u.id && (isActive === false || (role !== null && role !== "ADMIN"))) throw ApiError.badRequest("You cannot deactivate or demote yourself");
  if (role !== null && !["ADMIN", "STAFF"].includes(role)) throw ApiError.badRequest("Invalid role");
  await tx(async (c) => {
    await c.query("UPDATE users SET is_active = COALESCE($2, is_active), role = COALESCE($3, role) WHERE id = $1", [id, isActive, role]);
    if (isActive === false) {
      await c.query("DELETE FROM sessions WHERE user_id = $1", [id]);
      // A removed co-host must stop getting guest details on their phone.
      await c.query("DELETE FROM push_subscriptions WHERE user_id = $1", [id]);
    }
  });
  await audit(u.id, "user.updated", "User", id, { isActive, role }, null);
  return new Response(null, { status: 204 });
});
