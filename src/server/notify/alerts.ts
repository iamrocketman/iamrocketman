import "server-only";
import { queryOne } from "../db";
import { config } from "../env";
import { esc } from "./format";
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
  const link = `${config.siteUrl}${url}`;
  const text = `${a.title}\n\n${a.message}\n\nOpen alerts: ${link}`;
  const html = `<p style="font-family:Arial,sans-serif;font-size:16px;font-weight:bold">${esc(a.title)}</p><p style="font-family:Arial,sans-serif">${esc(a.message)}</p><p><a href="${esc(link)}">Open alerts</a></p>`;
  await notifyHosts(
    { key: `alert:${id}`, kind: "alert", title: a.title, body: a.message, url, bookingId: a.bookingId, isAlert: true },
    { subject: `Alert: ${a.title}`, html, text },
  );
  return true;
}
