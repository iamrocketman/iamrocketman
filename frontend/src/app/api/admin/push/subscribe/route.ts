import { queryOne } from "@/server/db";
import { ApiError } from "@/server/errors";
import { body, optStr, route, str } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { audit } from "@/server/security";
import { pushPublicKey } from "@/server/notify/mailer";
import { allowedEndpoint, b64Len, pushInfo } from "@/server/admin/push";

export const POST = route(async (req) => {
  const u = await requireAdmin(req);
  const b = await body<Record<string, unknown>>(req);
  const endpoint = str(b, "endpoint");
  const keys = b?.keys as Record<string, unknown> | undefined;
  const p256dh = str(keys, "p256dh"), auth = str(keys, "auth");
  const deviceIn = optStr(b, "device");
  if (!pushPublicKey()) throw new ApiError(422, "PUSH_NOT_CONFIGURED", "Push notifications are not set up on the server (VAPID keys missing).");
  if (Buffer.byteLength(endpoint) > 1000 || !allowedEndpoint(endpoint)) throw new ApiError(422, "BAD_SUBSCRIPTION", "This browser's push service is not supported.");
  if (b64Len(p256dh) !== 65 || b64Len(auth) !== 16) throw new ApiError(422, "BAD_SUBSCRIPTION", "Invalid subscription keys.");
   
  const device = [...(deviceIn ?? "").replace(/[\u0000-\u001F\u007F-\u009F]/g, "")].slice(0, 60).join("");
  const row = (await queryOne<{ id: string }>(
    `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, device) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (endpoint) DO UPDATE SET user_id = $1, p256dh = $3, auth = $4, device = $5, created_at = now()
     RETURNING id`, [u.id, endpoint, p256dh, auth, device]))!;
  await audit(u.id, "push.subscribed", "PushSubscription", row.id, { device }, null);
  return pushInfo(u.id);
});
