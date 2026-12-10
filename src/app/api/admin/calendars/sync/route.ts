import { route } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { enforce } from "@/server/security";
import { syncAll } from "@/server/calendar/sync";
import { SYNC_LIMIT } from "@/server/admin/properties";

export const maxDuration = 60;

export const POST = route(async (req) => {
  const u = await requireAdmin(req);
  await enforce(...SYNC_LIMIT(u.id));
  return syncAll("manual");
});
