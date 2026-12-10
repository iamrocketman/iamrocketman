import { pool } from "@/server/db";
import { ApiError } from "@/server/errors";
import { route, uuid } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { audit } from "@/server/security";

export const DELETE = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  const id = uuid(p.id);
  const r = await pool().query("DELETE FROM blocked_dates WHERE id = $1", [id]);
  if (!r.rowCount) throw ApiError.notFound("Block");
  await audit(u.id, "block.deleted", "BlockedDate", id, null, null);
  return new Response(null, { status: 204 });
});
