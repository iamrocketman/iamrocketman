import "server-only";
import { later } from "./route";
import { query, pool } from "./db";
import { now as clockNow, todayIn, DEFAULT_TZ } from "./dates";
import { audit, rateLimit } from "./security";
import { config } from "./env";
import { report } from "./report";
import { BOOKING_COLS, type BookingRow } from "./booking/model";
import { HELD_STATUSES } from "./booking/rules";
import { expireStaleHolds, expireUnansweredRequests, autoComplete } from "./booking/service";
import { purgeOldIdPhotos } from "./booking/details";
import { raiseAlert } from "./notify/alerts";
import { notifyHosts, pruneOutbox, runDue } from "./notify/outbox";
import * as notify from "./notify/templates";
import { esc, dhakaDateTime, shortDate, longDate } from "./notify/format";
import { looksLikeReservation, syncAll } from "./calendar/sync";
import { claimReviewRequests } from "./reviews";
import { expireChanges } from "./booking/changes";

// Time-based checks. Each notice has a dedupe key naming its event,
// so running these again never repeats a message. On Vercel Hobby
// they run after ordinary API traffic (at most once a minute, see `scheduleTick`) and from the
// daily cron.

export const HOST_REMINDERS_H = [2, 12];
/** Guest stay emails: hours before check-in, before check-out, and after check-out. */
export const ARRIVAL_EMAIL_H = 12;
export const CHECKOUT_EMAIL_H = 12; // the review request goes REVIEW_EMAIL_H (2) hours after check-out, see reviews.ts

/** The moment a stay starts or ends, as a timestamptz (date + the apartment's time, in its time zone). */
const CHECK_IN_AT = "((b.check_in + p.check_in_time::time) AT TIME ZONE p.timezone)";
const CHECK_OUT_AT = "((b.check_out + p.check_out_time::time) AT TIME ZONE p.timezone)";

/**
 * Confirmed stays whose arrival ("checkin") or check-out reminder ("checkout") email is due and not yet queued.
 * The check-out reminder waits until the guest has arrived and the arrival email is at least an hour old,
 * so a booking confirmed at the last minute never gets both at once, or in the wrong order.
 */
async function stayEmailsDue(kind: "checkin" | "checkout"): Promise<BookingRow[]> {
  const cond = kind === "checkin"
    ? `now() >= ${CHECK_IN_AT} - make_interval(hours => ${ARRIVAL_EMAIL_H}) AND now() < ${CHECK_OUT_AT}
       AND NOT EXISTS (SELECT 1 FROM notification_outbox o WHERE o.dedupe_key = 'checkin:' || b.id || ':' || b.check_in::text)`
    : `now() >= ${CHECK_OUT_AT} - make_interval(hours => ${CHECKOUT_EMAIL_H}) AND now() >= ${CHECK_IN_AT} AND now() < ${CHECK_OUT_AT}
       AND NOT EXISTS (SELECT 1 FROM notification_outbox o WHERE o.dedupe_key = 'checkout:' || b.id || ':' || b.check_out::text)
       AND NOT EXISTS (SELECT 1 FROM notification_outbox o WHERE o.dedupe_key LIKE 'checkin:' || b.id || ':%' AND o.created_at > now() - interval '1 hour')`;
  return query<BookingRow>(
    `SELECT ${BOOKING_COLS} FROM bookings WHERE id IN (
       SELECT b.id FROM bookings b JOIN properties p ON p.id = b.property_id
        WHERE b.status = 'CONFIRMED' AND b.check_out >= (now() AT TIME ZONE 'Asia/Dhaka')::date - 1 AND ${cond}
        LIMIT 50)`);
}
export const PAY_REMINDER_H = 2;

export async function tick() {
  try {
    await run();
  } catch (e) {
    report("reminders", e);
    console.warn("reminder checks failed:", e instanceof Error ? e.message : "");
  }
  await runDue(200);
}

async function run() {
  const db = pool();
  // 1. Expire unpaid holds and unanswered requests (both flag the booking for a notice).
  await expireStaleHolds(db, null);
  await expireUnansweredRequests(db);
  await expireChanges(db); // unpaid date-change holds free their dates

  // 2. Turn flagged bookings into notices (claiming the flag first).
  const due = await query<BookingRow>(`UPDATE bookings SET expiry_notice_due = false WHERE expiry_notice_due RETURNING ${BOOKING_COLS}`);
  for (const b of due) {
    await audit(null, b.status === "REJECTED" ? "booking.request_expired" : "booking.payment_expired", "Booking", b.id, { reference: b.reference, status: b.status }, null);
    if (b.status === "REJECTED") {
      await notify.requestExpired(b);
      await raiseAlert({
        kind: "REQUEST_EXPIRED", title: `Request ${b.reference} expired without an answer`,
        message: "Nobody approved or rejected it within 24 hours. The guest was told we could not reply in time.",
        bookingId: b.id, key: `request_expired:${b.id}`,
      });
    } else await notify.bookingExpired(b);
  }

  // 3. Remind hosts about requests still waiting.
  for (const hours of HOST_REMINDERS_H) {
    const waiting = await query<{ id: string; reference: string; first: string; prop: string; check_in: string; check_out: string }>(
      `SELECT b.id, b.reference, split_part(b.guest_name, ' ', 1) AS first, p.name AS prop, b.check_in, b.check_out
         FROM bookings b JOIN properties p ON p.id = b.property_id
        WHERE b.status = 'PENDING_APPROVAL' AND b.created_at < now() - make_interval(hours => $1::int)
          AND (b.approval_expires_at IS NULL OR b.approval_expires_at > now())
          AND NOT EXISTS (SELECT 1 FROM notification_outbox o WHERE o.dedupe_key LIKE 'remind' || $1::int || 'h:' || b.id || '%')`,
      [hours]);
    for (const w of waiting) {
      const title = `Request waiting ${hours} hours`;
      const body = `${w.reference}: ${w.first}, ${w.prop}, ${shortDate(w.check_in)} to ${shortDate(w.check_out)}. It expires 24 hours after it was sent.`;
      const link = `${config.siteUrl}/admin`;
      await notifyHosts(
        { key: `remind${hours}h:${w.id}`, kind: "request_reminder", title, body, url: "/admin", bookingId: w.id, isAlert: false },
        {
          subject: `Reminder: request ${w.reference} is waiting`,
          html: `<p><b>${esc(title)}</b></p><p>${esc(body)}</p><p><a href="${esc(link)}">Open the inbox</a></p>`,
          text: `${title}\n\n${body}\n\nAnswer it: ${link}`,
        },
      );
    }
  }

  // 4. Remind guests whose payment deadline is close (only if they had time to pay already).
  const paying = await query<BookingRow>(
    `SELECT ${BOOKING_COLS} FROM bookings WHERE status = 'AWAITING_PAYMENT' AND payment_expires_at > now()
        AND payment_expires_at < now() + make_interval(hours => $1::int) AND approved_at < now() - interval '1 hour'`,
    [PAY_REMINDER_H]);
  for (const b of paying) await notify.paymentReminder(b);

  // 5. Airbnb reservations overlapping a held or confirmed direct booking: a double booking.
  const clashes = await query<{ id: string; reference: string; uid: string; summary: string; start_date: string; end_date: string; cal: string }>(
    `SELECT b.id, b.reference, e.uid, e.summary, e.start_date, e.end_date, c.name AS cal
       FROM bookings b
       JOIN external_calendar_events e ON e.property_id = b.property_id AND e.start_date < b.check_out AND e.end_date > b.check_in
       JOIN external_calendars c ON c.id = e.calendar_id AND c.is_active
      WHERE b.status IN ${HELD_STATUSES} AND NOT (b.status = 'AWAITING_PAYMENT' AND b.payment_expires_at < now()) AND b.check_out > CURRENT_DATE`);
  const day = (d: string) => longDate(d).slice(4); // "5 Jan 2030"
  for (const c of clashes) {
    if (!looksLikeReservation(c.summary)) continue;
    await raiseAlert({
      kind: "AIRBNB_CLASH", title: `Possible double booking: ${c.reference}`,
      message: `${c.cal} has a reservation from ${day(c.start_date)} to ${day(c.end_date)} that overlaps booking ${c.reference}. Check Airbnb now and cancel one of them.`,
      bookingId: c.id, key: `clash:${c.id}:${c.uid}`,
    });
  }

  // 6-8. The guest's stay emails, timed from the apartment's check-in and check-out times (Dhaka):
  //   arrival details 12 hours before check-in (at once if confirmed later), a check-out reminder
  //   12 hours before check-out, and the review request 2 hours after check-out. Each goes once
  //   (outbox dedupe key), and they never overtake each other: see `stayEmailsDue`.
  for (const b of await stayEmailsDue("checkin")) await notify.checkInDetails(b);
  for (const b of await stayEmailsDue("checkout")) await notify.checkOutReminder(b);
  for (const { booking, token } of await claimReviewRequests()) await notify.reviewRequested(booking, token);

  // 9. Calendars that have not synced successfully for 3 hours (one alert per calendar per day).
  const failing = await query<{ id: string; cal: string; prop: string; last_success_at: Date | null }>(
    `SELECT c.id, c.name AS cal, p.name AS prop, c.last_success_at FROM external_calendars c JOIN properties p ON p.id = c.property_id
      WHERE c.is_active AND p.status = 'ACTIVE' AND c.last_error IS NOT NULL
        AND COALESCE(c.last_success_at, c.created_at) < now() - interval '3 hours'`);
  const today = todayIn(DEFAULT_TZ, clockNow());
  for (const f of failing) {
    await raiseAlert({
      kind: "CALENDAR_SYNC_FAILING", title: `${f.cal} calendar for ${f.prop} is not syncing`,
      message: `The last successful import was ${f.last_success_at ? dhakaDateTime(f.last_success_at) : "never"}. New Airbnb bookings may not block the website. Check the calendar link in the property settings.`,
      bookingId: null, key: `syncfail:${f.id}:${today}`,
    });
  }
}

/**
 * Run the time-based checks after this response is sent, at most once a minute across all
 * instances (a shared counter in rate_limits), and the Airbnb sync at most every 30 minutes. Called from busy routes so reminders and
 * expiries happen close to on time without a frequent cron.
 */
export function scheduleTick() {
  {
    later(async () => {
      // Airbnb calendars every 30 minutes, when there is traffic.
      if (await rateLimit("system:sync", 1, 1800).catch(() => false)) await syncAll("scheduled");
      if (await rateLimit("system:tick", 1, 60).catch(() => false)) await tick();
    });
  }
}

/** The daily job (Vercel Cron): every background task, once. */
export async function daily() {
  const results = await syncAll("scheduled");
  await tick();
  const completed = await autoComplete().catch(() => 0);
  const purged = await purgeOldIdPhotos(pool()).catch(() => 0);
  await pruneOutbox().catch(() => {});
  await query("DELETE FROM rate_limits WHERE window_start < now() - interval '1 day'").catch(() => {});
  await query("DELETE FROM date_holds WHERE expires_at < now()").catch(() => {});
  await query("DELETE FROM sessions WHERE expires_at < now()").catch(() => {});
  await query("DELETE FROM calendar_sync_logs WHERE started_at < now() - interval '90 days'").catch(() => {});
  return { calendars: results.length, calendarFailures: results.filter((r) => !r.ok).length, completed, purgedIdPhotos: purged };
}
