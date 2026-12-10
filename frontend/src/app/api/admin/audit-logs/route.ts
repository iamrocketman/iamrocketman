import { query } from "@/server/db";
import { ApiError } from "@/server/errors";
import { route } from "@/server/route";
import { requireAdmin, requireAdminRole } from "@/server/auth";

export const GET = route(async (req) => {
  const u = await requireAdmin(req);
  requireAdminRole(u);
  const sp = new URL(req.url).searchParams;
  const ls = sp.get("limit");
  if (ls !== null && !/^-?\d+$/.test(ls)) throw ApiError.badRequest("Failed to deserialize query string: limit: invalid digit found in string");
  const limit = Math.min(500, Math.max(1, ls === null ? 100 : Number(ls)));
  return query(
    `SELECT a.id, u.email AS "userEmail", a.action, a.entity_type AS "entityType", a.entity_id AS "entityId", a.details, a.ip, a.created_at AS "createdAt"
       FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
      WHERE ($1::text IS NULL OR a.entity_id = $1) ORDER BY a.created_at DESC LIMIT $2`, [sp.get("entity_id"), limit]);
});
