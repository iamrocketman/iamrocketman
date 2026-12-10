import { query } from "@/server/db";
import { ApiError } from "@/server/errors";
import { body, isUuid, route, uuid } from "@/server/route";
import { requireAdmin } from "@/server/auth";

export const PUT = route<{ id: string }>(async (req, p) => {
  await requireAdmin(req);
  const id = uuid(p.id);
  const b = await body<{ ids?: unknown }>(req);
  if (!Array.isArray(b?.ids) || !b.ids.every(isUuid)) throw ApiError.badRequest("Invalid request body: missing or invalid field `ids`");
  await query("UPDATE property_images i SET sort_order = o.ord FROM unnest($2::uuid[]) WITH ORDINALITY AS o(id, ord) WHERE i.id = o.id AND i.property_id = $1", [id, b.ids]);
  return new Response(null, { status: 204 });
});
