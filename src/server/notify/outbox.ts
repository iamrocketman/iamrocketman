import "server-only";
import { report } from "../report";
import { query, queryOne, pool } from "../db";
import type { Db } from "../db";
import type { Content } from "./branded";
import { deliverEmail, deliverPush, type Outcome } from "./mailer";

// Reliable notifications: every booking email and push is written to
// notification_outbox with a dedupe key naming one event, then delivered. A row is claimed with a
// 2-minute lease so two senders never deliver it twice; failures retry after 1m, 5m, 30m, 2h and
// the 5th failure marks it DEAD and raises a host alert. Content is erased once a row is finished.

export const MAX_ATTEMPTS = 5;

export function backoffSecs(attempts: number) {
  return attempts <= 1 ? 60 : attempts === 2 ? 300 : attempts === 3 ? 1800 : 7200;
}

export type Email = {
  key: string; kind: string; to: string; subject: string; html: string; text: string;
  replyTo: string | null; bookingId: string | null; isAlert: boolean;
};

/** Queue an email. Returns null if this event was already queued. */
export async function enqueueEmail(e: Email, db: Db = pool()): Promise<string | null> {
  const r = await queryOne<{ id: string }>(
    `INSERT INTO notification_outbox (channel, dedupe_key, kind, recipient, subject, body_html, body_text, reply_to, booking_id, is_alert)
     VALUES ('EMAIL', $1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`,
    [e.key, e.kind, e.to, e.subject, e.html, e.text, e.replyTo || null, e.bookingId, e.isAlert],
    db,
  );
  return r?.id ?? null;
}

/** Short, lock-screen-safe push content. No emojis. */
export type Push = { key: string; kind: string; title: string; body: string; url: string; bookingId: string | null; isAlert: boolean };

/** Queue a push to every device of every active admin user. */
export async function enqueuePushToHosts(p: Push): Promise<string[]> {
  const payload = { title: p.title, body: p.body, url: p.url, tag: p.kind };
  const rows = await query<{ id: string }>(
    `INSERT INTO notification_outbox (channel, dedupe_key, kind, recipient, subject, push_payload, booking_id, is_alert)
     SELECT 'PUSH', $1 || ':' || s.id, $2, s.id::text, $3, $4, $5, $6
       FROM push_subscriptions s JOIN users u ON u.id = s.user_id
      WHERE u.is_active
     ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`,
    [p.key, p.kind, p.title, JSON.stringify(payload), p.bookingId, p.isAlert],
  );
  return rows.map((r) => r.id);
}

/** Push + optional email to the hosts, delivered now (retried later if needed). */
export async function notifyHosts(p: Push, email: Content | null) {
  const { adminRecipients } = await import("./templates");
  let ids: string[] = [];
  try {
    ids = await enqueuePushToHosts(p);
  } catch (e) {
    console.error("could not queue push:", p.kind, e instanceof Error ? e.message : "");
  }
  if (email) {
    for (const to of await adminRecipients()) {
      const id = await enqueueEmail({ key: `${p.key}:mail:${to}`, kind: p.kind, to, ...email, replyTo: null, bookingId: p.bookingId, isAlert: p.isAlert }).catch(() => null);
      if (id) ids.push(id);
    }
  }
  for (const id of ids) await deliver(id);
}

type Claimed = {
  id: string; channel: string; kind: string; recipient: string; subject: string; body_html: string | null; body_text: string | null;
  reply_to: string | null; push_payload: unknown; booking_id: string | null; is_alert: boolean; attempts: number;
};

const claimSql = (filter: string) => `UPDATE notification_outbox SET status = 'SENDING', locked_until = now() + interval '2 minutes', attempts = attempts + 1
  WHERE id = (SELECT id FROM notification_outbox
               WHERE ((status IN ('PENDING','FAILED') AND next_attempt_at <= now())
                      OR (status = 'SENDING' AND locked_until < now()))${filter}
               ORDER BY next_attempt_at LIMIT 1 FOR UPDATE SKIP LOCKED)
  RETURNING id, channel, kind, recipient, subject, body_html, body_text, reply_to, push_payload, booking_id, is_alert, attempts`;

/** Try to deliver one row now (no-op if someone else holds it or it is not due). */
export async function deliver(id: string) {
  try {
    const c = await queryOne<Claimed>(claimSql(" AND id = $1"), [id]);
    if (c) await attempt(c);
  } catch (e) {
    console.error("outbox claim failed:", e instanceof Error ? e.message : "");
  }
}

/** Deliver everything that is due. Returns how many rows were attempted. */
export async function runDue(max: number): Promise<number> {
  let n = 0;
  while (n < max) {
    let c: Claimed | null;
    try {
      c = await queryOne<Claimed>(claimSql(""));
    } catch (e) {
      console.error("outbox claim failed:", e instanceof Error ? e.message : "");
      break;
    }
    if (!c) break;
    await attempt(c);
    n++;
  }
  return n;
}

const finish = (set: string) =>
  `UPDATE notification_outbox SET ${set}, body_html = NULL, body_text = NULL, push_payload = NULL, locked_until = NULL WHERE id = $1`;

async function attempt(c: Claimed) {
  let outcome: Outcome;
  if (c.channel === "EMAIL") {
    outcome = await deliverEmail(c.recipient, c.subject, c.body_html ?? "", c.body_text ?? "", c.reply_to, c.kind);
  } else {
    const sub = /^[0-9a-f-]{36}$/i.test(c.recipient)
      ? await queryOne<{ endpoint: string; p256dh: string; auth: string }>(
          "SELECT s.endpoint, s.p256dh, s.auth FROM push_subscriptions s JOIN users u ON u.id = s.user_id WHERE s.id = $1 AND u.is_active",
          [c.recipient],
        ).catch(() => null)
      : null;
    if (!sub) outcome = { kind: "skipped", why: "subscription removed" };
    else {
      outcome = await deliverPush(sub.endpoint, sub.p256dh, sub.auth, c.push_payload ?? {});
      if (outcome.kind === "gone") await query("DELETE FROM push_subscriptions WHERE id::text = $1", [c.recipient]).catch(() => {});
      if (outcome.kind === "sent") await query("UPDATE push_subscriptions SET last_used_at = now() WHERE id::text = $1", [c.recipient]).catch(() => {});
    }
  }
  try {
    switch (outcome.kind) {
      case "sent":
        await query(finish("status = 'SENT', sent_at = now(), last_error = NULL"), [c.id]);
        break;
      case "skipped":
        await query(finish("status = 'SKIPPED', last_error = $2"), [c.id, outcome.why]);
        break;
      case "gone":
        await query(finish("status = 'SKIPPED', last_error = 'subscription gone'"), [c.id]);
        break;
      case "failed": {
        const why = [...outcome.why].slice(0, 300).join("");
        if (c.attempts >= MAX_ATTEMPTS) {
          report("notification", new Error(`${c.kind} ${c.channel} failed for good`));
          console.error(`notification failed for good: ${c.kind} ${c.channel}: ${why}`);
          await query(finish("status = 'DEAD', last_error = $2"), [c.id, why]);
          if (!c.is_alert) {
            const { raiseAlert } = await import("./alerts");
            const to = c.channel === "EMAIL" ? c.recipient : "a host's device";
            await raiseAlert({
              kind: "NOTIFICATION_FAILED",
              title: `Could not send a notification (${c.kind.replaceAll("_", " ")})`,
              message: `${c.channel.toLowerCase()} to ${to} failed ${MAX_ATTEMPTS} times. Last error: ${why}`,
              bookingId: c.booking_id,
              key: `dead:${c.id}`,
            });
          }
        } else {
          console.warn(`notification failed; will retry: ${c.kind} ${c.channel} attempt ${c.attempts}: ${why}`);
          await query(
            "UPDATE notification_outbox SET status = 'FAILED', last_error = $2, locked_until = NULL, next_attempt_at = now() + make_interval(secs => $3) WHERE id = $1",
            [c.id, why, backoffSecs(c.attempts)],
          );
        }
      }
    }
  } catch (e) {
    console.error("outbox update failed:", e instanceof Error ? e.message : "");
  }
}

/** Old finished rows are kept 30 days for troubleshooting (their content is already erased). */
export async function pruneOutbox() {
  await query("DELETE FROM notification_outbox WHERE status IN ('SENT','SKIPPED','DEAD') AND created_at < now() - interval '30 days'");
}
