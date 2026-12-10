import { pool, query } from "@/server/db";
import { ApiError } from "@/server/errors";
import { body, route, str, uuid } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { audit } from "@/server/security";
import { clean } from "@/server/validate";

export const PATCH = route<{ id: string }>(async (req, p) => {
  await requireAdmin(req);
  const id = uuid(p.id);
  const alt = [...clean(str(await body(req), "alt"))].slice(0, 200).join("");
  await query("UPDATE property_images SET alt = $2 WHERE id = $1", [id, alt]);
  return new Response(null, { status: 204 });
});

export const DELETE = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  const id = uuid(p.id);
  const r = await pool().query("DELETE FROM property_images WHERE id = $1", [id]);
  if (!r.rowCount) throw ApiError.notFound("Image");
  await audit(u.id, "image.deleted", "PropertyImage", id, null, null);
  return new Response(null, { status: 204 });
});
