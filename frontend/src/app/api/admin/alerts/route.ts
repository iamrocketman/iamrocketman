import { query } from "@/server/db";
import { ApiError } from "@/server/errors";
import { route } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { ALERT_SELECT } from "@/server/admin/push";

export const GET = route(async (req) => {
  await requireAdmin(req);
  const a = new URL(req.url).searchParams.get("all");
  if (a !== null && a !== "true" && a !== "false") throw ApiError.badRequest("Failed to deserialize query string: all: provided string was not `true` or `false`");
  return query(ALERT_SELECT + "WHERE $1 OR a.resolved_at IS NULL ORDER BY a.resolved_at IS NOT NULL, a.created_at DESC LIMIT 200", [a === "true"]);
});
