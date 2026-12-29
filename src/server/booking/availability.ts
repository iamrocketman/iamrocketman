import "server-only";
import { query, type Db, pool } from "../db";
import { HELD_STATUSES } from "./rules";

export type Conflict = { kind: "booking" | "external" | "block"; id: string; start: string; end: string; label: string };
export type DateRange = { start: string; end: string };
/** Dates another visitor is booking, free again after `until`. `id` is public; the visitor's key is not. */
export type PublicHold = { id: string; start: string; end: string; until: string };

type CalendarRow = { kind: Conflict["kind"] | "hold"; id: string; start: string; end: string; label: string };

/** Everything on the calendar between two dates, in one read. Visitors' 5-minute holds only when asked for. */
function calendarRows(propertyId: string, checkIn: string, checkOut: string, excludeBooking: string | null, withHolds: boolean, db: Db): Promise<CalendarRow[]> {
  return query<CalendarRow>(
    `SELECT 'booking' AS kind, id, check_in AS start, check_out AS "end", 'Direct booking ' || reference AS label
       FROM bookings
      WHERE property_id = $1 AND status IN ${HELD_STATUSES}
        AND NOT (status = 'AWAITING_PAYMENT' AND payment_expires_at < now())
        AND check_in < $3 AND check_out > $2
        AND ($4::uuid IS NULL OR id <> $4)
     UNION ALL
     SELECT 'external', e.id, e.start_date, e.end_date, c.name || ': ' || COALESCE(NULLIF(e.summary, ''), 'Blocked')
       FROM external_calendar_events e JOIN external_calendars c ON c.id = e.calendar_id
      WHERE e.property_id = $1 AND c.is_active
        AND e.start_date < $3 AND e.end_date > $2
     UNION ALL
     -- New dates a guest is paying for (a date change waiting for payment or its check)
     SELECT 'booking', c.id, c.new_check_in, c.new_check_out, 'Date change held for ' || b.reference
       FROM booking_changes c JOIN bookings b ON b.id = c.booking_id
      WHERE c.property_id = $1 AND (c.status = 'PAYMENT_SUBMITTED' OR (c.status = 'AWAITING_PAYMENT' AND c.expires_at > now()))
        AND c.new_check_in < $3 AND c.new_check_out > $2
        AND ($4::uuid IS NULL OR c.booking_id <> $4)
     UNION ALL
     SELECT 'block', id, start_date, end_date, 'Manual block' || COALESCE(': ' || NULLIF(reason, ''), '')
       FROM blocked_dates
      WHERE property_id = $1 AND start_date < $3 AND end_date > $2
     UNION ALL
     SELECT 'hold', id, check_in, check_out, to_char(expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
       FROM date_holds
      WHERE $5 AND property_id = $1 AND expires_at > now() AND check_in < $3 AND check_out > $2
     ORDER BY 3`,
    [propertyId, checkIn, checkOut, excludeBooking, withHolds],
    db,
  );
}

export async function findConflicts(propertyId: string, checkIn: string, checkOut: string, excludeBooking: string | null, db: Db = pool()): Promise<Conflict[]> {
  const rows = await calendarRows(propertyId, checkIn, checkOut, excludeBooking, false, db);
  return rows.map((r) => ({ kind: r.kind as Conflict["kind"], id: r.id, start: r.start, end: r.end, label: r.label }));
}

export function mergeRanges(ranges: DateRange[]): DateRange[] {
  const sorted = [...ranges].sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  const out: DateRange[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end) {
      if (r.end > last.end) last.end = r.end;
    } else out.push({ ...r });
  }
  return out;
}

export async function unavailableRanges(propertyId: string, from: string, to: string, db: Db = pool()): Promise<DateRange[]> {
  return clip(await findConflicts(propertyId, from, to, null, db), from, to);
}

const clip = (rows: DateRange[], from: string, to: string) =>
  mergeRanges(rows.map((x) => ({ start: x.start > from ? x.start : from, end: x.end < to ? x.end : to })));

/** Booked dates and visitors' holds for the public calendar, in one read. */
export async function publicDates(propertyId: string, from: string, to: string, db: Db = pool()): Promise<{ unavailable: DateRange[]; holds: PublicHold[] }> {
  const rows = await calendarRows(propertyId, from, to, null, true, db);
  return {
    unavailable: clip(rows.filter((r) => r.kind !== "hold"), from, to),
    holds: rows.filter((r) => r.kind === "hold").map((r) => ({ id: r.id, start: r.start, end: r.end, until: r.label })),
  };
}

/** Serialise bookings per property for the rest of the transaction (prevents double booking). */
export async function lockPropertyCalendar(propertyId: string, db: Db) {
  await query("SELECT pg_advisory_xact_lock(hashtext($1))::text", [`lakeviewstay:property:${propertyId}`], db);
}
