import "server-only";
import { query } from "../db";
import { pushPublicKey } from "../notify/mailer";

const PUSH_HOSTS = ["fcm.googleapis.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com"];

export function allowedEndpoint(endpoint: string): boolean {
  let u: URL;
  try {
    u = new URL(endpoint);
  } catch {
    return false;
  }
  return u.protocol === "https:" && u.port === "" && PUSH_HOSTS.some((p) => u.hostname === p || u.hostname.endsWith(`.${p}`));
}

/** Decoded length of a base64url key, or null when it isn't valid base64url. */
export function b64Len(v: string): number | null {
  const s = v.replace(/=+$/, "");
  if (!/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) return null;
  return Buffer.from(s, "base64url").length;
}

export async function pushInfo(userId: string) {
  const devices = await query(
    `SELECT id, device, left(encode(sha256(convert_to(endpoint, 'UTF8')), 'hex'), 16) AS "endpointTag", created_at AS "createdAt", last_used_at AS "lastUsedAt"
       FROM push_subscriptions WHERE user_id = $1 ORDER BY created_at`, [userId]);
  const key = pushPublicKey();
  return { configured: key !== null, publicKey: key, devices };
}

export const ALERT_SELECT = `SELECT a.id, a.kind, a.title, a.message, a.booking_id AS "bookingId", a.created_at AS "createdAt", a.resolved_at AS "resolvedAt",
    u.email AS "resolvedBy"
  FROM admin_alerts a LEFT JOIN users u ON u.id = a.resolved_by `;
