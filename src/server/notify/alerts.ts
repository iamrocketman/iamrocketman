import "server-only";
import { queryOne } from "../db";
import { config } from "../env";
import { branded } from "./branded";
import { notifyHosts } from "./outbox";

export type Alert = { kind: string; title: string; message: string; bookingId: string | null; key: string };

/** Record a host alert once (dedupe key) and push + email it. Returns true if it is new. */
export async function raiseAlert(a: Alert): Promise<boolean> {
  let id: string | null = null;
  try {
    id = (await queryOne<{ id: string }>(
      `INSERT INTO admin_alerts (kind, title, message, booking_id, dedupe_key) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`,
      [a.kind, a.title, a.message, a.bookingId, a.key],
    ))?.id ?? null;
  } catch (e) {
    console.error("could not record alert:", a.kind, e instanceof Error ? e.message : "");
    return false;
  }
  if (!id) return false;
  console.warn("host alert raised:", a.kind, a.title);
  const url = "/admin/alerts";
  await notifyHosts(
    { key: `alert:${id}`, kind: "alert", title: a.title, body: a.message, url, bookingId: a.bookingId, isAlert: true },
    branded("lakeview-host-notice", { SUBJECT: `Alert: ${a.title}`, TITLE: a.title, DETAILS: a.message, ACTION_LINK: `${config.siteUrl}${url}` }),
  );
  return true;
}
