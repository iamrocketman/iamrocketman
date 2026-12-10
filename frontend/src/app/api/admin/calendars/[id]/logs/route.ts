import { query } from "@/server/db";
import { route, uuid } from "@/server/route";
import { requireAdmin } from "@/server/auth";

export const GET = route<{ id: string }>(async (req, p) => {
  await requireAdmin(req);
  return query(
    `SELECT id, trigger, ok, message, added, updated, removed, conflicts, started_at AS "startedAt", finished_at AS "finishedAt"
       FROM calendar_sync_logs WHERE calendar_id = $1 ORDER BY started_at DESC LIMIT 50`, [uuid(p.id)]);
});
