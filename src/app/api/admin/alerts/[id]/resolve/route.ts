import { queryOne } from "@/server/db";
import { ApiError } from "@/server/errors";
import { route, uuid } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { audit } from "@/server/security";
import { ALERT_SELECT } from "@/server/admin/push";

export const POST = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  const id = uuid(p.id);
  const done = await queryOne("UPDATE admin_alerts SET resolved_at = now(), resolved_by = $2 WHERE id = $1 AND resolved_at IS NULL RETURNING id", [id, u.id]);
  const a = await queryOne<{ kind: string; resolvedBy: string | null }>(ALERT_SELECT + "WHERE a.id = $1", [id]);
  if (!a) throw ApiError.notFound("Alert");
  if (!done) throw new ApiError(409, "ALREADY_HANDLED", "Someone already resolved this alert.").withData({ resolvedBy: a.resolvedBy });
  await audit(u.id, "alert.resolved", "AdminAlert", id, { kind: a.kind }, null);
  return a;
});
