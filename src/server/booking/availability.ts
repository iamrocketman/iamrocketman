import "server-only";
import { query, type Db, pool } from "../db";
import { HELD_STATUSES } from "./rules";

export type Conflict = { kind: "booking" | "external" | "block"; id: string; start: string; end: string; label: string };
export type DateRange = { start: string; end: string };

export async function findConflicts(propertyId: string, checkIn: string, checkOut: string, excludeBooking: string | null, db: Db = pool()): Promise<Conflict[]> {
  const rows = await query<{ kind: string; id: string; start: string; end: string; label: string }>(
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
     ORDER BY 3`,
    [propertyId, checkIn, checkOut, excludeBooking],
    db,
  );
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
  const c = await findConflicts(propertyId, from, to, null, db);
  return mergeRanges(c.map((x) => ({ start: x.start > from ? x.start : from, end: x.end < to ? x.end : to })));
}

/** Serialise bookings per property for the rest of the transaction (prevents double booking). */
export async function lockPropertyCalendar(propertyId: string, db: Db) {
  await query("SELECT pg_advisory_xact_lock(hashtext($1))::text", [`lakeviewstay:property:${propertyId}`], db);
}
