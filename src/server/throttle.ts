import "server-only";

// A cheap first line of defence against floods: per-instance, in-memory counters, so an
// abusive visitor is turned away before any database query or image resize happens.
// Vercel's own DDoS mitigation handles network-level floods in front of this; the
// database-backed limits in security.ts still guard sign-in, bookings and payments.

type Hit = { start: number; count: number };
const windows = new Map<string, Hit>();
const MAX_KEYS = 20_000;

/** True when `key` may go ahead: at most `limit` calls per `windowMs` on this instance. */
export function allow(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  let h = windows.get(key);
  if (!h || now - h.start >= windowMs) {
    if (!h && windows.size >= MAX_KEYS) sweep(now, windowMs);
    h = { start: now, count: 0 };
    windows.set(key, h);
  }
  h.count += 1;
  return h.count <= limit;
}

function sweep(now: number, windowMs: number) {
  for (const [k, h] of windows) if (now - h.start >= windowMs) windows.delete(k);
  // Still full (a flood of distinct keys): drop the oldest half rather than grow without bound.
  if (windows.size >= MAX_KEYS) [...windows.keys()].slice(0, MAX_KEYS / 2).forEach((k) => windows.delete(k));
}

/** For tests. */
export function resetThrottle() {
  windows.clear();
}
