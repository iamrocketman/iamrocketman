import { query } from "@/server/db";
import { ApiError } from "@/server/errors";
import { body, route, uuid } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { audit } from "@/server/security";

export const PATCH = route<{ id: string }>(async (req, p) => {
  await requireAdmin(req);
  const id = uuid(p.id);
  const b = await body<{ isPublished?: unknown }>(req);
  if (typeof b?.isPublished !== "boolean") throw ApiError.badRequest("Invalid request body: missing or invalid field `isPublished`");
  await query("UPDATE reviews SET is_published = $2 WHERE id = $1", [id, b.isPublished]);
  return new Response(null, { status: 204 });
});

export const DELETE = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  const id = uuid(p.id);
  await query("DELETE FROM reviews WHERE id = $1", [id]);
  await audit(u.id, "review.deleted", "Review", id, null, null);
  return new Response(null, { status: 204 });
});
