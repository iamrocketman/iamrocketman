import { query } from "@/server/db";
import { ApiError } from "@/server/errors";
import { body, isUuid, optStr, route } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { audit } from "@/server/security";
import { pushInfo } from "@/server/admin/push";

export const POST = route(async (req) => {
  const u = await requireAdmin(req);
  const b = await body<Record<string, unknown>>(req);
  const endpoint = optStr(b, "endpoint");
  const id = b?.id ?? null;
  if (id !== null && !isUuid(id)) throw ApiError.badRequest("Invalid request body: id: UUID parsing failed");
  await query("DELETE FROM push_subscriptions WHERE user_id = $1 AND (endpoint = $2 OR id = $3)", [u.id, endpoint, id]);
  await audit(u.id, "push.unsubscribed", "PushSubscription", id, null, null);
  return pushInfo(u.id);
});
