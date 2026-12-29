import "server-only";
import { sendNotification, setVapidDetails } from "web-push";
import { config } from "../env";

/** What happened to one delivery attempt. */
export type Outcome = { kind: "sent" } | { kind: "skipped"; why: string } | { kind: "failed"; why: string } | { kind: "gone" };

/** Tests only: record messages instead of sending them (never active in production). */
export type Captured = { emails: { to: string; subject: string; text: string }[]; pushes: { endpoint: string; payload: unknown }[]; failNext: number };
declare global {
  var __lakeviewCapture: Captured | undefined;
}
function capture(): Captured | null {
  return process.env.NODE_ENV === "test" ? (globalThis.__lakeviewCapture ?? null) : null;
}
function captureFails(c: Captured) {
  if (c.failNext > 0) {
    c.failNext--;
    return true;
  }
  return false;
}

// Each kind of email goes out from its own address on the EMAIL_FROM domain, under the EMAIL_FROM name,
// e.g. "Lakeview Stay <booking@lakeviewstay.space>". Kinds not listed (account emails) use the EMAIL_FROM address itself.
//   booking@  everything a guest gets about a booking: requests, confirmations, payments, review requests
//   admin@    everything the hosts get: new requests, payments to verify, new reviews, alerts
const SENDERS: Record<string, string> = {
  booking_requested: "booking", booking_rejected: "booking", booking_withdrawn: "booking", booking_cancelled: "booking",
  booking_released: "booking", request_expired: "booking", booking_confirmed: "booking",
  payment_requested: "booking", payment_reminder: "booking", payment_rejected: "booking", review_request: "booking",
  payment_received: "booking", check_in: "booking", check_out: "booking", guest_cancelled: "booking",
  date_changed: "booking", change_awaiting_payment: "booking", change_rejected: "booking", refund_sent: "booking",
  booking_requested_host: "admin", booking_withdrawn_host: "admin", new_request: "admin", request_reminder: "admin",
  payment_submitted: "admin", alert: "admin", review_submitted: "admin",
  guest_cancelled_host: "admin", date_changed_host: "admin", change_payment_submitted: "admin", payment_verified: "admin",
};

/**
 * The From header for one kind of email: EMAIL_FROM with the part before the @ swapped.
 * An address set in EMAIL_FROM_BOOKING or EMAIL_FROM_ADMIN wins for that group.
 */
export function senderFor(from: string, kind: string | null, overrides: Record<string, string | undefined> = config.emailSenders): string {
  const local = kind ? SENDERS[kind] : undefined;
  if (!local) return from;
  const address = overrides[local];
  if (address) return address.includes("<") ? address : `${from.match(/^(.*?)\s*</)?.[1] ?? ""} <${address}>`.trim();
  return from.replace(/[^\s<>@]+@/, `${local}@`);
}

/** Send an email through Resend. Never logs the API key; logs the text only in local development. */
export async function deliverEmail(to: string, subject: string, html: string, text: string, replyTo: string | null, kind: string | null = null): Promise<Outcome> {
  const cap = capture();
  if (cap) {
    if (captureFails(cap)) return { kind: "failed", why: "test failure" };
    cap.emails.push({ to, subject, text });
    return { kind: "sent" };
  }
  const { resendApiKey: key, emailFrom: from } = config;
  if (!key || !from) {
    if (!config.cookieSecure) console.info(`email not configured; DEV copy follows\nTo: ${to}\nSubject: ${subject}\n${text}`);
    else console.warn(`email not configured (RESEND_API_KEY/EMAIL_FROM); skipped: ${subject}`);
    return { kind: "skipped", why: "email not configured" };
  }
  const body: Record<string, unknown> = { from: senderFor(from, kind), to: [to], subject, html, text };
  if (replyTo) body.reply_to = replyTo;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    return r.ok ? { kind: "sent" } : { kind: "failed", why: `Resend returned ${r.status}` };
  } catch (e) {
    return { kind: "failed", why: `network: ${e instanceof Error ? e.name : "error"}` };
  }
}

let vapidState: "unset" | "ok" | "invalid" = "unset";
function vapidReady(): boolean {
  if (vapidState === "unset") {
    const { publicKey, privateKey, subject } = config.vapid;
    if (!publicKey || !privateKey) vapidState = "invalid";
    else {
      try {
        setVapidDetails(subject ?? "mailto:admin@example.com", publicKey, privateKey);
        vapidState = "ok";
      } catch (e) {
        console.error("VAPID keys are invalid; push notifications are disabled:", e instanceof Error ? e.message : "");
        vapidState = "invalid";
      }
    }
  }
  return vapidState === "ok";
}

export function pushPublicKey(): string | null {
  return vapidReady() ? config.vapid.publicKey! : null;
}

/** Send one Web Push message. The endpoint is never logged (it works like a credential). */
export async function deliverPush(endpoint: string, p256dh: string, auth: string, payload: unknown): Promise<Outcome> {
  const cap = capture();
  if (cap) {
    if (captureFails(cap)) return { kind: "failed", why: "test failure" };
    if (endpoint.includes("gone")) return { kind: "gone" };
    cap.pushes.push({ endpoint, payload });
    return { kind: "sent" };
  }
  if (!vapidReady()) return { kind: "skipped", why: "push not configured" };
  if (!endpoint.startsWith("https://")) return { kind: "failed", why: "endpoint must be https" };
  try {
    await sendNotification({ endpoint, keys: { p256dh, auth } }, JSON.stringify(payload ?? {}), {
      TTL: 24 * 3600,
      urgency: "high",
      timeout: 10_000,
    });
    return { kind: "sent" };
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) return { kind: "gone" };
    return { kind: "failed", why: status ? `push service returned ${status}` : "network error" };
  }
}
