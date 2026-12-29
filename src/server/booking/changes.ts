import "server-only";
import type { PoolClient } from "pg";
import { query, queryOne, tx, type Db, pool } from "../db";
import { ApiError } from "../errors";
import { parseTz } from "../dates";
import { findConflicts, lockPropertyCalendar } from "./availability";
import { refuseIfHeld } from "./holds";
import { expireStaleHolds, unavailableError } from "./service";
import { BOOKING_COLS, type BookingRow } from "./model";
import { checkStayRules, quote } from "./rules";
import { PAY_WINDOW_HOURS, recomputePaymentStatus } from "./flow";
import { CHANGE_MIN_HOURS, LOCK_HOURS, refundAmount, refundPercent } from "@/lib/policy";

// Guest self-service on a confirmed booking: cancel under the refund policy, or move the stay to
// other free dates (src/lib/policy.ts). Every step re-reads the booking inside a transaction and
// changes it with a conditional update, so a stale page or a double click can't apply anything twice.

export const OPEN_CHANGE = "('AWAITING_PAYMENT', 'PAYMENT_SUBMITTED')";

export type ChangeRow = {
  id: string; booking_id: string; property_id: string; old_check_in: string; old_check_out: string;
  new_check_in: string; new_check_out: string; new_nights: number; new_nightly_rate: number; new_subtotal: number;
  new_cleaning_fee: number; new_total: number; difference: number; status: string; expires_at: Date | null;
  method: string | null; sender_number: string | null; trx_id: string | null; created_at: Date; decided_at: Date | null;
};
const CHANGE_COLS = `id, booking_id, property_id, old_check_in, old_check_out, new_check_in, new_check_out, new_nights, new_nightly_rate,
  new_subtotal, new_cleaning_fee, new_total, difference, status, expires_at, method, sender_number, trx_id, created_at, decided_at`;

export const changeDto = (c: ChangeRow) => ({
  id: c.id, status: c.status, oldCheckIn: c.old_check_in, oldCheckOut: c.old_check_out, checkIn: c.new_check_in, checkOut: c.new_check_out,
  nights: c.new_nights, nightlyRate: c.new_nightly_rate, newTotal: c.new_total, difference: c.difference, expiresAt: c.expires_at,
  method: c.method, senderNumber: c.sender_number, trxId: c.trx_id, createdAt: c.created_at, decidedAt: c.decided_at,
});

/** The booking's check-in moment (date at the apartment's check-in time, in its time zone). */
export async function checkInAt(bookingId: string, db: Db = pool()): Promise<Date> {
  const r = await queryOne<{ at: Date }>(
    `SELECT ((b.check_in + p.check_in_time::time) AT TIME ZONE p.timezone) AS at FROM bookings b JOIN properties p ON p.id = b.property_id WHERE b.id = $1`,
    [bookingId], db);
  if (!r) throw ApiError.notFound("Booking");
  return r.at;
}

/** Hours from now to the booking's check-in moment (its date at the apartment's check-in time, in its time zone). */
export async function hoursToCheckIn(bookingId: string, db: Db = pool()): Promise<number> {
  const r = await queryOne<{ h: number }>(
    `SELECT EXTRACT(EPOCH FROM (((b.check_in + p.check_in_time::time) AT TIME ZONE p.timezone) - now())) / 3600 AS h
       FROM bookings b JOIN properties p ON p.id = b.property_id WHERE b.id = $1`, [bookingId], db);
  if (!r) throw ApiError.notFound("Booking");
  return Number(r.h);
}

/** What the guest has paid so far: verified money, plus a payment still waiting for the host to check. */
async function paidSoFar(db: Db, id: string): Promise<number> {
  const r = await queryOne<{ s: number }>(
    "SELECT COALESCE(sum(amount), 0)::bigint AS s FROM payments WHERE booking_id = $1 AND review IN ('VERIFIED', 'SUBMITTED')", [id], db);
  return Math.max(0, r!.s);
}

/** The cancellation terms right now, for the account page and the cancel button. */
export async function cancellationTerms(id: string, db: Db = pool()) {
  const hours = await hoursToCheckIn(id, db);
  const paid = await paidSoFar(db, id);
  const percent = refundPercent(hours);
  return { hoursToCheckIn: hours, paid, percent, refund: percent === null ? 0 : refundAmount(paid, percent), locked: hours < LOCK_HOURS };
}

const locked = () =>
  new ApiError(409, "LOCKED", `Your check-in is less than ${LOCK_HOURS} hours away, so this booking is locked and can't be cancelled or changed online. Please contact us.`);

/** A guest cancels a paid or confirmed booking. Returns the cancelled booking and the refund owed. */
export async function guestCancel(id: string): Promise<{ booking: BookingRow; refund: number; percent: number }> {
  return tx(async (c) => {
    const cur = await queryOne<BookingRow>(`SELECT ${BOOKING_COLS} FROM bookings WHERE id = $1 FOR UPDATE`, [id], c);
    if (!cur) throw ApiError.notFound("Booking");
    if (cur.status !== "CONFIRMED" && cur.status !== "PAYMENT_SUBMITTED")
      throw new ApiError(409, "NOT_CANCELLABLE", "This booking can't be cancelled online. Please contact us.");
    const t = await cancellationTerms(cur.id, c);
    if (t.percent === null) throw locked();
    await c.query(`UPDATE booking_changes SET status = 'WITHDRAWN', decided_at = now() WHERE booking_id = $1 AND status IN ${OPEN_CHANGE}`, [id]);
    const b = (await queryOne<BookingRow>(
      `UPDATE bookings SET status = 'CANCELLED', cancelled_at = now(), updated_at = now(), refund_due = $2,
              cancel_reason = $3
        WHERE id = $1 AND status IN ('CONFIRMED', 'PAYMENT_SUBMITTED') RETURNING ${BOOKING_COLS}`,
      [id, t.refund, `Cancelled by the guest ${Math.floor(t.hoursToCheckIn / 24)} days before check-in (${t.percent}% refund)`], c))!;
    return { booking: b, refund: t.refund, percent: t.percent };
  });
}

export type ChangePlan = {
  checkIn: string; checkOut: string; nights: number; nightlyRate: number; subtotal: number; cleaningFee: number;
  newTotal: number; oldTotal: number; difference: number; payNow: number; refund: number; balanceAfter: number;
};

/** Check new dates for a booking and price them (no changes made). Throws 409/422 with a reason when not possible. */
async function plan(db: Db, b: BookingRow, checkIn: string, checkOut: string): Promise<ChangePlan> {
  if (b.status !== "CONFIRMED") throw new ApiError(409, "NOT_CHANGEABLE", "Only a confirmed booking can be moved to other dates.");
  const hours = await hoursToCheckIn(b.id, db);
  if (hours < CHANGE_MIN_HOURS)
    throw new ApiError(409, "LOCKED", "Dates can be changed online until 7 days before check-in. Please contact us.");
  if (checkIn === b.check_in && checkOut === b.check_out) throw new ApiError(422, "RULE_VIOLATION", "Those are already your dates.").withField("checkIn");
  const p = (await queryOne<{ nightly_price: number; cleaning_fee: number; min_nights: number; max_nights: number; max_guests: number; timezone: string }>(
    "SELECT nightly_price, cleaning_fee, min_nights, max_nights, max_guests, timezone FROM properties WHERE id = $1", [b.property_id], db))!;
  // The database clock, like the check-in times above (one clock for every policy decision).
  const today = (await queryOne<{ d: string }>("SELECT (now() AT TIME ZONE $1)::date::text AS d", [parseTz(p.timezone)], db))!.d;
  const v = checkStayRules({ minNights: p.min_nights, maxNights: p.max_nights, maxGuests: p.max_guests }, checkIn, checkOut, b.guests, today, false);
  if (v) throw new ApiError(422, "RULE_VIOLATION", v.message).withField(v.field);
  if (checkIn <= today) throw new ApiError(422, "RULE_VIOLATION", "Choose a check-in date from tomorrow on.").withField("checkIn");
  const conflicts = await findConflicts(b.property_id, checkIn, checkOut, b.id, db);
  if (conflicts.length) throw unavailableError("Sorry, those dates are not free. Please choose other dates.", conflicts);
  await refuseIfHeld(b.property_id, checkIn, checkOut, null, db);
  // Today's prices for the new stay; a coupon's discount stays with the booking.
  const price = quote(p.nightly_price > 0 ? p.nightly_price : b.nightly_rate, p.cleaning_fee, checkIn, checkOut);
  if (!price) throw ApiError.badRequest("Invalid stay length");
  const newTotal = Math.max(0, price.total - b.discount_amount);
  const difference = newTotal - b.total_amount;
  // Cheaper: the balance due at check-in shrinks first; anything beyond it is refunded.
  const cut = difference < 0 ? Math.min(-difference, b.balance_amount) : 0;
  const refund = difference < 0 ? -difference - cut : 0;
  return {
    checkIn, checkOut, nights: price.nights, nightlyRate: price.nightlyRate, subtotal: price.subtotal, cleaningFee: price.cleaningFee,
    newTotal, oldTotal: b.total_amount, difference, payNow: Math.max(0, difference), refund, balanceAfter: b.balance_amount - cut,
  };
}

async function lockedBooking(c: Db, id: string): Promise<BookingRow> {
  const b = await queryOne<BookingRow>(`SELECT ${BOOKING_COLS} FROM bookings WHERE id = $1 FOR UPDATE`, [id], c);
  if (!b) throw ApiError.notFound("Booking");
  return b;
}

/** Price new dates without changing anything (the account page's "check price"). */
export async function previewChange(id: string, checkIn: string, checkOut: string): Promise<ChangePlan> {
  const b = await queryOne<BookingRow>(`SELECT ${BOOKING_COLS} FROM bookings WHERE id = $1`, [id]);
  if (!b) throw ApiError.notFound("Booking");
  return plan(pool(), b, checkIn, checkOut);
}

/** Move the booking's dates and money to a plan (inside the caller's transaction, calendar locked). */
async function applyPlan(c: PoolClient, b: BookingRow, x: ChangePlan) {
  try {
    await c.query(
      `UPDATE bookings SET check_in = $2, check_out = $3, nights = $4, nightly_rate = $5, subtotal = $6, cleaning_fee = $7, total_amount = $8,
              balance_amount = $9, deposit_amount = $10, refund_due = refund_due + $11, refund_sent_at = CASE WHEN $11 > 0 THEN NULL ELSE refund_sent_at END,
              updated_at = now()
        WHERE id = $1`,
      [b.id, x.checkIn, x.checkOut, x.nights, x.nightlyRate, x.subtotal, x.cleaningFee, x.newTotal, x.balanceAfter,
        x.newTotal - x.balanceAfter, x.refund]);
  } catch (e) {
    if ((e as { code?: string }).code === "23P01") throw unavailableError("Sorry, those dates were just booked. Please choose other dates.", []);
    throw e;
  }
}

export type ChangeResult = { booking: BookingRow; change: ChangeRow; plan: ChangePlan };

/**
 * The guest asks for new dates. Same price or cheaper: applied now. Dearer: the new dates are held
 * for PAY_WINDOW_HOURS while the guest pays the difference; the host verifies it to apply the change.
 */
export async function requestChange(id: string, checkIn: string, checkOut: string): Promise<ChangeResult> {
  return tx(async (c) => {
    const pre = await queryOne<{ property_id: string }>("SELECT property_id FROM bookings WHERE id = $1", [id], c);
    if (!pre) throw ApiError.notFound("Booking");
    await lockPropertyCalendar(pre.property_id, c);
    await expireStaleHolds(c, pre.property_id);
    await expireChanges(c);
    const b = await lockedBooking(c, id);
    // A newer request replaces one still waiting for payment; one already paid waits for the host.
    const open = await queryOne<{ status: string }>(`SELECT status FROM booking_changes WHERE booking_id = $1 AND status IN ${OPEN_CHANGE}`, [id], c);
    if (open?.status === "PAYMENT_SUBMITTED")
      throw new ApiError(409, "CHANGE_PENDING", "Your last date change is waiting for us to check your payment. Please wait for that first.");
    await c.query("UPDATE booking_changes SET status = 'WITHDRAWN', decided_at = now() WHERE booking_id = $1 AND status = 'AWAITING_PAYMENT'", [id]);
    const x = await plan(c, b, checkIn, checkOut);
    const applied = x.difference <= 0;
    const change = (await queryOne<ChangeRow>(
      `INSERT INTO booking_changes (booking_id, property_id, old_check_in, old_check_out, new_check_in, new_check_out, new_nights, new_nightly_rate,
              new_subtotal, new_cleaning_fee, new_total, difference, status, expires_at, decided_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,
               CASE WHEN $13 = 'AWAITING_PAYMENT' THEN now() + make_interval(hours => $14) END, CASE WHEN $13 = 'APPLIED' THEN now() END)
       RETURNING ${CHANGE_COLS}`,
      [id, b.property_id, b.check_in, b.check_out, x.checkIn, x.checkOut, x.nights, x.nightlyRate, x.subtotal, x.cleaningFee, x.newTotal,
        x.difference, applied ? "APPLIED" : "AWAITING_PAYMENT", PAY_WINDOW_HOURS], c))!;
    if (applied) {
      await applyPlan(c, b, x);
      await recomputePaymentStatus(c, id);
    }
    return { booking: await lockedBooking(c, id), change, plan: x };
  });
}

/** The guest reports paying the difference for a held change. */
export async function submitChangePayment(id: string, p: { method: string; senderNumber: string; trxId: string }): Promise<ChangeResult> {
  return tx(async (c) => {
    const used = await queryOne("SELECT 1 FROM payments WHERE trx_id = $1 UNION ALL SELECT 1 FROM booking_changes WHERE trx_id = $1", [p.trxId], c);
    if (used) throw new ApiError(409, "DUPLICATE_TRX_ID", "This transaction ID has already been used. Please check it and try again.").withField("trxId");
    const change = await queryOne<ChangeRow>(
      `UPDATE booking_changes SET status = 'PAYMENT_SUBMITTED', method = $2, sender_number = $3, trx_id = $4
        WHERE booking_id = $1 AND status = 'AWAITING_PAYMENT' AND expires_at > now() RETURNING ${CHANGE_COLS}`,
      [id, p.method, p.senderNumber, p.trxId], c);
    if (!change)
      throw new ApiError(409, "NO_OPEN_CHANGE", "There is no date change waiting for payment (it may have expired). Please choose your new dates again.");
    const b = await lockedBooking(c, id);
    return { booking: b, change, plan: planOf(b, change) };
  });
}

function planOf(b: BookingRow, ch: ChangeRow): ChangePlan {
  return {
    checkIn: ch.new_check_in, checkOut: ch.new_check_out, nights: ch.new_nights, nightlyRate: ch.new_nightly_rate, subtotal: ch.new_subtotal,
    cleaningFee: ch.new_cleaning_fee, newTotal: ch.new_total, oldTotal: ch.new_total - ch.difference, difference: ch.difference,
    payNow: Math.max(0, ch.difference), refund: 0, balanceAfter: b.balance_amount,
  };
}

/** The guest drops a change still waiting for payment: the held dates are freed. */
export async function withdrawChange(id: string): Promise<ChangeRow> {
  const r = await queryOne<ChangeRow>(
    `UPDATE booking_changes SET status = 'WITHDRAWN', decided_at = now() WHERE booking_id = $1 AND status = 'AWAITING_PAYMENT' RETURNING ${CHANGE_COLS}`, [id]);
  if (!r) throw new ApiError(409, "NO_OPEN_CHANGE", "There is no date change you can withdraw.");
  return r;
}

/**
 * The difference arrived: apply the new dates (re-checked under the calendar lock). `by` is the host,
 * or null when the wallet's SMS matched; then `trxId` names the payment that was checked.
 */
export async function approveChange(id: string, by: string | null, trxId: string | null = null): Promise<ChangeResult> {
  return tx(async (c) => {
    const pre = await queryOne<{ property_id: string }>("SELECT property_id FROM bookings WHERE id = $1", [id], c);
    if (!pre) throw ApiError.notFound("Booking");
    await lockPropertyCalendar(pre.property_id, c);
    const ch = await queryOne<ChangeRow>(`SELECT ${CHANGE_COLS} FROM booking_changes WHERE booking_id = $1 AND status = 'PAYMENT_SUBMITTED' AND ($2::text IS NULL OR trx_id = $2) FOR UPDATE`, [id, trxId], c);
    if (!ch) throw new ApiError(409, "ALREADY_HANDLED", "There is no date change waiting for a payment check.");
    const b = await lockedBooking(c, id);
    if (b.status !== "CONFIRMED") throw new ApiError(409, "ALREADY_HANDLED", "The booking is no longer confirmed, so the change can't be applied.");
    const conflicts = await findConflicts(b.property_id, ch.new_check_in, ch.new_check_out, b.id, c);
    if (conflicts.length) throw unavailableError("Those dates are no longer free (for example an Airbnb booking arrived). Reject the change and refund the difference.", conflicts);
    const x = planOf(b, ch);
    // The difference is paid up front, so it joins the deposit; the balance at check-in is unchanged.
    await applyPlan(c, b, { ...x, balanceAfter: b.balance_amount });
    await c.query(
      `INSERT INTO payments (booking_id, amount, currency, method, status, kind, trx_id, sender_number, review, verified_at, verified_by, paid_at)
       VALUES ($1, $2, $3, $4, 'PAID', 'CHANGE', $5, $6, 'VERIFIED', now(), $7, now())`,
      [id, ch.difference, b.currency, ch.method, ch.trx_id, ch.sender_number, by]);
    await c.query("UPDATE booking_changes SET status = 'APPLIED', decided_at = now(), decided_by = $2 WHERE id = $1", [ch.id, by]);
    await recomputePaymentStatus(c, id);
    return { booking: await lockedBooking(c, id), change: { ...ch, status: "APPLIED" }, plan: x };
  });
}

/** The difference didn't arrive (or the dates can't be had): the held dates are freed; the booking keeps its old dates. */
export async function rejectChange(id: string, by: string): Promise<ChangeResult> {
  return tx(async (c) => {
    const ch = await queryOne<ChangeRow>(
      `UPDATE booking_changes SET status = 'REJECTED', decided_at = now(), decided_by = $2
        WHERE booking_id = $1 AND status IN ${OPEN_CHANGE} RETURNING ${CHANGE_COLS}`, [id, by], c);
    if (!ch) throw new ApiError(409, "ALREADY_HANDLED", "There is no open date change.");
    const b = await lockedBooking(c, id);
    return { booking: b, change: ch, plan: planOf(b, ch) };
  });
}

/** Unpaid change holds past their deadline free their dates. Returns the expired changes. */
export async function expireChanges(db: Db = pool()): Promise<ChangeRow[]> {
  return query<ChangeRow>(
    `UPDATE booking_changes SET status = 'EXPIRED', decided_at = now() WHERE status = 'AWAITING_PAYMENT' AND expires_at < now() RETURNING ${CHANGE_COLS}`, [], db);
}

export async function openChange(id: string, db: Db = pool()): Promise<ChangeRow | null> {
  return queryOne<ChangeRow>(`SELECT ${CHANGE_COLS} FROM booking_changes WHERE booking_id = $1 AND status IN ${OPEN_CHANGE}`, [id], db);
}

export async function lastChange(id: string, db: Db = pool()): Promise<ChangeRow | null> {
  return queryOne<ChangeRow>(`SELECT ${CHANGE_COLS} FROM booking_changes WHERE booking_id = $1 ORDER BY created_at DESC LIMIT 1`, [id], db);
}

/** The host sent the refund: record the money going out and close the refund. */
export async function refundSent(id: string, by: string, method: string, note: string | null): Promise<BookingRow> {
  return tx(async (c) => {
    const b = await lockedBooking(c, id);
    if (b.refund_due <= 0 || b.refund_sent_at) throw new ApiError(409, "ALREADY_HANDLED", "There is no refund waiting to be sent.");
    await c.query(
      `INSERT INTO payments (booking_id, amount, currency, method, status, kind, review, verified_at, verified_by, paid_at, notes)
       VALUES ($1, $2, $3, $4, 'REFUNDED', 'REFUND', 'VERIFIED', now(), $5, now(), $6)`,
      [id, -b.refund_due, b.currency, method, by, note]);
    await c.query("UPDATE bookings SET refund_sent_at = now(), refund_note = $2, updated_at = now() WHERE id = $1", [id, note]);
    await recomputePaymentStatus(c, id);
    return lockedBooking(c, id);
  });
}
