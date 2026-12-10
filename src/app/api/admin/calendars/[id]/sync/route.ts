import { route, uuid } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { enforce } from "@/server/security";
import { syncCalendar } from "@/server/calendar/sync";
import { SYNC_LIMIT } from "@/server/admin/properties";

export const POST = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  const id = uuid(p.id);
  await enforce(...SYNC_LIMIT(u.id));
  return syncCalendar(id, "manual");
});
