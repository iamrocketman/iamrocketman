import { query } from "@/server/db";
import { ApiError } from "@/server/errors";
import { body, optStr, route, uuid } from "@/server/route";
import { requireAdmin, requireAdminRole } from "@/server/auth";
import { audit } from "@/server/security";
import { clean } from "@/server/validate";

export const PATCH = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  requireAdminRole(u);
  const id = uuid(p.id);
  const b = await body<Record<string, unknown>>(req);
  const isActive = b?.isActive ?? null;
  if (isActive !== null && typeof isActive !== "boolean") throw ApiError.badRequest("Invalid request body: invalid field `isActive`");
  const nameIn = optStr(b, "name");
  const name = nameIn === null ? null : [...clean(nameIn)].slice(0, 60).join("") || null;
  await query("UPDATE external_calendars SET is_active = COALESCE($2, is_active), name = COALESCE($3, name) WHERE id = $1", [id, isActive, name]);
  await audit(u.id, "calendar.updated", "ExternalCalendar", id, { isActive }, null);
  return new Response(null, { status: 204 });
});

export const DELETE = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  requireAdminRole(u);
  const id = uuid(p.id);
  await query("DELETE FROM external_calendars WHERE id = $1", [id]);
  await audit(u.id, "calendar.deleted", "ExternalCalendar", id, null, null);
  return new Response(null, { status: 204 });
});
