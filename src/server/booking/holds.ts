import "server-only";
import { query, queryOne, tx, type Db, pool } from "../db";
import { ApiError } from "../errors";
import { tokenHash } from "../auth";
import { now as clockNow, todayIn } from "../dates";
import { findConflicts, lockPropertyCalendar } from "./availability";
import { checkStayRules } from "./rules";

// The 5 minutes a visitor gets to fill in the form after picking dates. A hold keeps other
// visitors (and guests moving their dates) away. It never stops the host: approving, confirming
// and adding bookings in Admin ignore holds.

export const HOLD_MINUTES = 5;

/** The browser's secret for its hold: 32 to 64 hex characters. */
export function parseHoldKey(v: unknown): string | null {
  return typeof v === "string" && /^[0-9a-f]{32,64}$/.test(v) ? v : null;
}

/** 409 when another visitor is filling in the form for any of these nights. */
export async function refuseIfHeld(propertyId: string, checkIn: string, checkOut: string, key: string | null, db: Db = pool()) {
  const held = await queryOne(
    `SELECT 1 FROM date_holds
      WHERE property_id = $1 AND expires_at > now() AND check_in < $3 AND check_out > $2 AND ($4::text IS NULL OR key_hash <> $4) LIMIT 1`,
    [propertyId, checkIn, checkOut, key && tokenHash(key)], db);
  if (held)
    throw new ApiError(409, "DATES_HELD", "Another guest is booking some of these dates right now. Try again in a few minutes, or choose other dates.").withField("checkIn");
}

export type Hold = { id: string; checkIn: string; checkOut: string; secondsLeft: number };

/**
 * Keep these dates for HOLD_MINUTES. Each key has one hold: new dates replace the old ones and
 * start a new 5 minutes; asking again for the same dates (a page reload) keeps the time left.
 */
export async function holdDates(propertyId: string, checkIn: string, checkOut: string, key: string): Promise<Hold> {
  const p = await queryOne<{ min_nights: number; max_nights: number; max_guests: number; timezone: string }>(
    "SELECT min_nights, max_nights, max_guests, timezone FROM properties WHERE id = $1 AND status = 'ACTIVE' AND nightly_price > 0", [propertyId]);
  if (!p) throw new ApiError(404, "PROPERTY_NOT_FOUND", "This property is not available for booking");
  const v = checkStayRules({ minNights: p.min_nights, maxNights: p.max_nights, maxGuests: p.max_guests }, checkIn, checkOut, 1, todayIn(p.timezone, clockNow()), false);
  if (v) throw new ApiError(422, "RULE_VIOLATION", v.message).withField(v.field);
  return tx(async (c) => {
    await lockPropertyCalendar(propertyId, c);
    const conflicts = await findConflicts(propertyId, checkIn, checkOut, null, c);
    if (conflicts.length) throw new ApiError(409, "DATES_UNAVAILABLE", "Sorry, some of those dates are no longer available. Please choose different dates.").withField("checkIn");
    await refuseIfHeld(propertyId, checkIn, checkOut, key, c);
    const r = (await queryOne<{ id: string; seconds: number }>(
      `INSERT INTO date_holds AS h (property_id, check_in, check_out, key_hash, expires_at)
       VALUES ($1, $2, $3, $4, now() + make_interval(mins => $5))
       ON CONFLICT (key_hash) DO UPDATE SET property_id = EXCLUDED.property_id, check_in = EXCLUDED.check_in, check_out = EXCLUDED.check_out,
         expires_at = CASE WHEN h.expires_at > now() AND h.property_id = EXCLUDED.property_id AND h.check_in = EXCLUDED.check_in
                            AND h.check_out = EXCLUDED.check_out THEN h.expires_at ELSE EXCLUDED.expires_at END
       RETURNING id, ceil(extract(epoch FROM expires_at - now()))::int AS seconds`,
      [propertyId, checkIn, checkOut, tokenHash(key), HOLD_MINUTES], c))!;
    return { id: r.id, checkIn, checkOut, secondsLeft: r.seconds };
  });
}

/** Give the dates back early: the visitor cleared them, or their request was sent. */
export async function releaseHold(key: string, db: Db = pool()) {
  await query("DELETE FROM date_holds WHERE key_hash = $1", [tokenHash(key)], db);
}
