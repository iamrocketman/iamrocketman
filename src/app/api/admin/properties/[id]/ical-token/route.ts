import { query } from "@/server/db";
import { route, uuid } from "@/server/route";
import { newToken, requireAdmin, requireAdminRole } from "@/server/auth";
import { audit } from "@/server/security";
import { loadAdminProperty } from "@/server/admin/properties";

export const POST = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  requireAdminRole(u);
  const id = uuid(p.id);
  await query("UPDATE properties SET ical_export_token = $2 WHERE id = $1", [id, newToken()]);
  await audit(u.id, "property.ical_token_rotated", "Property", id, null, null);
  return loadAdminProperty(id);
});
