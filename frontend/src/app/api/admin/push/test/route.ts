import { randomUUID } from "node:crypto";
import { query } from "@/server/db";
import { route } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { enforce } from "@/server/security";
import { deliver } from "@/server/notify/outbox";

export const POST = route(async (req) => {
  const u = await requireAdmin(req);
  await enforce(`push:test:${u.id}`, 10, 3600, "Too many test notifications. Try again later.");
  const key = `test:${u.id}:${randomUUID()}`;
  const payload = { title: "Lakeview Stay", body: "Notifications are working on this device.", url: "/admin", tag: "test" };
  const ids = await query<{ id: string }>(
    `INSERT INTO notification_outbox (channel, dedupe_key, kind, recipient, subject, push_payload, is_alert)
     SELECT 'PUSH', $1 || ':' || id, 'test', id::text, 'Test', $2, true FROM push_subscriptions WHERE user_id = $3 RETURNING id`,
    [key, JSON.stringify(payload), u.id]);
  for (const r of ids) await deliver(r.id);
  return { queued: ids.length };
});
