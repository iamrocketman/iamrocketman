import "server-only";
import { query, queryOne, tx } from "../db";
import { datesChanged } from "../cache";
import { report } from "../report";
import { addDays, now, parseTz, rangesOverlap, todayIn } from "../dates";
import { HELD_STATUSES } from "../booking/rules";
import { lockPropertyCalendar } from "../booking/availability";
import { fetchCalendarText } from "./fetch";
import { buildIcs, parseIcs, type ExportEvent } from "./parse";

// iCal synchronisation. Polling only; dates only. A failed sync
// keeps previously imported events, so dates stay blocked (fail closed).

const PAST_KEEP_DAYS = 60;
const FUTURE_KEEP_DAYS = 800;

export type SyncResult = { calendarId: string; ok: boolean; added: number; updated: number; removed: number; conflicts: number; message: string | null };

/** Imported events that look like real reservations (vs. "Not available" blocks). */
export function looksLikeReservation(summary: string): boolean {
  const s = summary.toLowerCase();
  return s.includes("reserved") || s.includes("reservation") || s.includes("booking") || s.includes("booked");
}

/** Test hook: replace the network fetch (never set in production). */
export let feedSource: (url: string) => Promise<string> = fetchCalendarText;
export function setFeedSource(f: (url: string) => Promise<string>) {
  feedSource = f;
}

export async function syncCalendar(calendarId: string, trigger: string): Promise<SyncResult> {
  const result: SyncResult = { calendarId, ok: false, added: 0, updated: 0, removed: 0, conflicts: 0, message: null };
  let cal: { id: string; property_id: string; url: string; timezone: string } | null;
  try {
    cal = await queryOne(
      "SELECT c.id, c.property_id, c.url, p.timezone FROM external_calendars c JOIN properties p ON p.id = c.property_id WHERE c.id = $1",
      [calendarId],
    );
  } catch (e) {
    result.message = `database error: ${e instanceof Error ? e.message : e}`;
    return result;
  }
  if (!cal) {
    result.message = "Calendar not found";
    return result;
  }
  const startedAt = new Date();
  try {
    const r = await runSync(cal);
    if (r.added || r.updated || r.removed) datesChanged();
    const parts = [`${r.count} event(s) in feed`];
    if (r.conflicts > 0) parts.push(`${r.conflicts} imported reservation(s) overlap confirmed direct bookings — review now`);
    parts.push(...r.warnings.slice(0, 3));
    const message = parts.join(" · ");
    await query("UPDATE external_calendars SET last_sync_at = $2, last_success_at = $2, last_error = NULL, last_event_count = $3 WHERE id = $1", [cal.id, startedAt, r.count]).catch(() => {});
    await log(cal.id, trigger, true, message, r, startedAt);
    return { calendarId, ok: true, added: r.added, updated: r.updated, removed: r.removed, conflicts: r.conflicts, message };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    report("airbnb-sync", e);
    console.warn("calendar sync failed:", cal.id, message);
    await query("UPDATE external_calendars SET last_sync_at = $2, last_error = $3 WHERE id = $1", [cal.id, startedAt, message]).catch(() => {});
    await log(cal.id, trigger, false, message, { added: 0, updated: 0, removed: 0, conflicts: 0 }, startedAt);
    result.message = message;
    return result;
  }
}

async function log(cal: string, trigger: string, ok: boolean, message: string, c: { added: number; updated: number; removed: number; conflicts: number }, startedAt: Date) {
  await query(
    `INSERT INTO calendar_sync_logs (calendar_id, trigger, ok, message, added, updated, removed, conflicts, started_at, finished_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, now())`,
    [cal, trigger, ok, [...message].slice(0, 1000).join(""), c.added, c.updated, c.removed, c.conflicts, startedAt],
  ).catch((e) => console.error("failed to write sync log:", e instanceof Error ? e.message : ""));
}

async function runSync(cal: { id: string; property_id: string; url: string; timezone: string }) {
  const tz = parseTz(cal.timezone);
  const text = await feedSource(cal.url);
  const parsed = parseIcs(text, tz);
  const today = todayIn(tz, now());
  const lo = addDays(today, -PAST_KEEP_DAYS);
  const hi = addDays(today, FUTURE_KEEP_DAYS);
  const relevant = parsed.events.filter((e) => e.end > lo && e.start < hi);
  return tx(async (c) => {
    await lockPropertyCalendar(cal.property_id, c);
    const existing = await query<{ id: string; uid: string; summary: string; start_date: string; end_date: string }>(
      "SELECT id, uid, summary, start_date, end_date FROM external_calendar_events WHERE calendar_id = $1", [cal.id], c);
    const byUid = new Map(existing.map((e) => [e.uid, e]));
    const seen = new Set<string>();
    let added = 0;
    let updated = 0;
    for (const ev of relevant) {
      seen.add(ev.uid);
      const prev = byUid.get(ev.uid);
      if (!prev) {
        await c.query("INSERT INTO external_calendar_events (calendar_id, property_id, uid, summary, start_date, end_date) VALUES ($1,$2,$3,$4,$5,$6)",
          [cal.id, cal.property_id, ev.uid, ev.summary, ev.start, ev.end]);
        added++;
      } else if (prev.start_date !== ev.start || prev.end_date !== ev.end || prev.summary !== ev.summary) {
        await c.query("UPDATE external_calendar_events SET summary = $2, start_date = $3, end_date = $4, last_seen_at = now() WHERE id = $1",
          [prev.id, ev.summary, ev.start, ev.end]);
        updated++;
      }
    }
    await c.query("UPDATE external_calendar_events SET last_seen_at = now() WHERE calendar_id = $1", [cal.id]);
    // Events gone from the feed (e.g. cancelled on Airbnb) are removed.
    const stale = existing.filter((e) => !seen.has(e.uid)).map((e) => e.id);
    if (stale.length) await c.query("DELETE FROM external_calendar_events WHERE id = ANY($1)", [stale]);
    const confirmed = await query<{ check_in: string; check_out: string }>(
      `SELECT check_in, check_out FROM bookings WHERE property_id = $1 AND status IN ${HELD_STATUSES} AND check_out > $2`, [cal.property_id, today], c);
    const conflicts = relevant.filter((e) => looksLikeReservation(e.summary) && confirmed.some((b) => rangesOverlap(e.start, e.end, b.check_in, b.check_out))).length;
    return { added, updated, removed: stale.length, conflicts, count: relevant.length, warnings: parsed.warnings };
  });
}

/** Sync every active calendar of every active property, one at a time. */
export async function syncAll(trigger: string): Promise<SyncResult[]> {
  const ids = await query<{ id: string }>(
    "SELECT c.id FROM external_calendars c JOIN properties p ON p.id = c.property_id WHERE c.is_active AND p.status = 'ACTIVE'",
  ).catch(() => []);
  const out: SyncResult[] = [];
  for (const { id } of ids) out.push(await syncCalendar(id, trigger));
  return out;
}

/**
 * Re-sync this property's calendars that are older than `maxAgeSecs`, waiting at most `budgetMs`.
 * On timeout we continue with what we have (availability is still enforced; the host re-checks).
 */
export async function refreshStale(propertyId: string, maxAgeSecs: number, budgetMs: number) {
  const ids = await query<{ id: string }>(
    "SELECT id FROM external_calendars WHERE property_id = $1 AND is_active AND (last_sync_at IS NULL OR last_sync_at < now() - make_interval(secs => $2))",
    [propertyId, maxAgeSecs],
  ).catch(() => []);
  if (!ids.length) return;
  await Promise.race([Promise.all(ids.map(({ id }) => syncCalendar(id, "on-demand"))), new Promise((r) => setTimeout(r, budgetMs))]);
}

/** Export feed: held direct bookings + manual blocks (never imported events). Null for an unknown token. */
export async function buildPropertyExport(token: string): Promise<string | null> {
  const prop = await queryOne<{ id: string; name: string; timezone: string }>("SELECT id, name, timezone FROM properties WHERE ical_export_token = $1", [token]);
  if (!prop) return null;
  const from = addDays(todayIn(prop.timezone), -30);
  const [bookings, blocks] = await Promise.all([
    query<{ id: string; check_in: string; check_out: string; updated_at: Date }>(
      `SELECT id, check_in, check_out, updated_at FROM bookings WHERE property_id = $1 AND status IN ${HELD_STATUSES}
         AND NOT (status = 'AWAITING_PAYMENT' AND payment_expires_at < now()) AND check_out > $2
       UNION ALL
       -- new dates held for a guest's date change while they pay the difference
       SELECT id, new_check_in, new_check_out, created_at FROM booking_changes WHERE property_id = $1
         AND (status = 'PAYMENT_SUBMITTED' OR (status = 'AWAITING_PAYMENT' AND expires_at > now())) AND new_check_out > $2
       ORDER BY 2`, [prop.id, from]),
    query<{ id: string; start_date: string; end_date: string; created_at: Date }>(
      "SELECT id, start_date, end_date, created_at FROM blocked_dates WHERE property_id = $1 AND end_date > $2 ORDER BY start_date", [prop.id, from]),
  ]);
  const events: ExportEvent[] = [
    ...bookings.map((b) => ({ uid: `booking-${b.id}@lakeviewstay`, start: b.check_in, end: b.check_out, summary: "Reserved (Lakeview Stay direct booking)", stamp: b.updated_at })),
    ...blocks.map((b) => ({ uid: `block-${b.id}@lakeviewstay`, start: b.start_date, end: b.end_date, summary: "Not available (Lakeview Stay)", stamp: b.created_at })),
  ];
  return buildIcs(`Lakeview Stay – ${prop.name}`, events);
}

