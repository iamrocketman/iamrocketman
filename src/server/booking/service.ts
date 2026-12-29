import "server-only";
import { randomInt } from "node:crypto";
import { query, queryOne, tx, type Db, pool } from "../db";
import { ApiError } from "../errors";
import { now as clockNow, parseTz, todayIn } from "../dates";
import { findConflicts, lockPropertyCalendar, type Conflict } from "./availability";
import { checkStayRules, quote, splitDeposit } from "./rules";
import { BOOKING_COLS, type BookingRow } from "./model";
import { insertDetails, type GuestDetails } from "./details";
import { refuseIfHeld, releaseHold } from "./holds";

// Transactional booking operations. Every write that can make
// dates unavailable takes the property's advisory lock, re-checks all three availability
// sources, then writes. The bookings_no_overlap EXCLUDE constraint is the final backstop (23P01).

export type NewBooking = {
  propertyId: string; checkIn: string; checkOut: string; guests: number;
  guestName: string; guestEmail: string; guestPhone: string; guestMessage: string | null;
  internalNotes: string | null; guestId: string | null; details: GuestDetails | null;
  /** The visitor's own 5-minute hold on these dates, if any. */
  holdKey?: string | null;
};

const REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

export function generateReference(): string {
  let s = "LS-";
  for (let i = 0; i < 8; i++) s += REF_ALPHABET[randomInt(REF_ALPHABET.length)];
  return s;
}

export function unavailableError(message: string, conflicts: Conflict[]): ApiError {
  const e = new ApiError(409, "DATES_UNAVAILABLE", message).withField("checkIn");
  return conflicts.length ? e.withData({ conflicts }) : e;
}

/** Map an exclusion-constraint violation (double booking) to a 409. */
export function mapOverlap(e: unknown, msg: string): unknown {
  return (e as { code?: string })?.code === "23P01" ? unavailableError(msg, []) : e;
}

/** Cancel approved bookings whose payment window has passed, freeing their dates. */
export async function expireStaleHolds(db: Db, propertyId: string | null): Promise<BookingRow[]> {
  return query<BookingRow>(
    `UPDATE bookings SET status = 'CANCELLED', cancelled_at = now(), cancel_reason = 'Payment was not received in time', expiry_notice_due = true, updated_at = now()
      WHERE status = 'AWAITING_PAYMENT' AND payment_expires_at < now() AND ($1::uuid IS NULL OR property_id = $1)
      RETURNING ${BOOKING_COLS}`,
    [propertyId],
    db,
  );
}

/** Requests nobody answered within 24 hours: closed, and the guest told we could not reply in time. */
export async function expireUnansweredRequests(db: Db): Promise<number> {
  const r = await db.query(
    `UPDATE bookings SET status = 'REJECTED', rejected_at = now(), cancelled_at = now(),
            cancel_reason = 'We could not reply in time', expiry_notice_due = true, updated_at = now()
      WHERE status = 'PENDING_APPROVAL' AND approval_expires_at < now()`,
  );
  return r.rowCount ?? 0;
}

/** Create a PENDING request (website) or a CONFIRMED booking (admin, confirm = true). */
export async function createBooking(input: NewBooking, source: "WEBSITE" | "ADMIN", confirm: boolean): Promise<BookingRow> {
  const notFound = () => new ApiError(404, "PROPERTY_NOT_FOUND", "This property is not available for booking");
  const p = await queryOne<{ status: string; nightly_price: number; cleaning_fee: number; currency: string; min_nights: number; max_nights: number; max_guests: number; timezone: string }>(
    "SELECT status, nightly_price, cleaning_fee, currency, min_nights, max_nights, max_guests, timezone FROM properties WHERE id = $1",
    [input.propertyId],
  );
  if (!p) throw notFound();
  if (p.status !== "ACTIVE" && source === "WEBSITE") throw notFound();
  if (p.nightly_price <= 0 && source === "WEBSITE")
    throw new ApiError(422, "RULE_VIOLATION", "This property is not open for online booking requests yet. Please contact us directly.");
  const today = todayIn(parseTz(p.timezone), clockNow());
  const v = checkStayRules({ minNights: p.min_nights, maxNights: p.max_nights, maxGuests: p.max_guests }, input.checkIn, input.checkOut, input.guests, today, false);
  if (v) throw new ApiError(422, "RULE_VIOLATION", v.message).withField(v.field);
  const price = quote(p.nightly_price, p.cleaning_fee, input.checkIn, input.checkOut);
  if (!price) throw ApiError.badRequest("Invalid stay length");
  const justBooked = "Those dates were just booked. Please choose different dates.";
  try {
    return await tx(async (c) => {
      await lockPropertyCalendar(input.propertyId, c);
      await expireStaleHolds(c, input.propertyId);
      const conflicts = await findConflicts(input.propertyId, input.checkIn, input.checkOut, null, c);
      if (conflicts.length) throw unavailableError("Sorry, some of those dates are no longer available. Please choose different dates.", conflicts);
      if (source === "WEBSITE") await refuseIfHeld(input.propertyId, input.checkIn, input.checkOut, input.holdKey ?? null, c);
      const status = confirm ? "CONFIRMED" : "PENDING_APPROVAL";
      const [deposit, balance] = splitDeposit(price.total, price.nights);
      let booking: BookingRow | null = null;
      for (let i = 0; i < 5 && !booking; i++) {
        // Only the reference's unique index is targeted: double bookings must still raise.
        booking = await queryOne<BookingRow>(
          `INSERT INTO bookings (reference, property_id, check_in, check_out, nights, guests, guest_name, guest_email, guest_phone,
                 guest_message, internal_notes, nightly_rate, subtotal, cleaning_fee, total_amount, currency, status, source, confirmed_at, guest_id,
                 deposit_amount, balance_amount, approval_expires_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::text,$18, CASE WHEN $17::text = 'CONFIRMED' THEN now() END, $19,
                 $20, $21, CASE WHEN $17::text = 'PENDING_APPROVAL' THEN now() + interval '24 hours' END)
           ON CONFLICT (reference) DO NOTHING
           RETURNING ${BOOKING_COLS}`,
          [generateReference(), input.propertyId, input.checkIn, input.checkOut, price.nights, input.guests, input.guestName, input.guestEmail,
            input.guestPhone, input.guestMessage, input.internalNotes, price.nightlyRate, price.subtotal, price.cleaningFee, price.total,
            p.currency, status, source, input.guestId, deposit, balance],
          c,
        );
      }
      if (!booking) throw new Error("could not allocate a booking reference");
      if (input.details) await insertDetails(c, booking.id, input.details);
      if (input.holdKey) await releaseHold(input.holdKey, c);
      return booking;
    });
  } catch (e) {
    throw mapOverlap(e, justBooked);
  }
}

export async function completeBooking(bookingId: string): Promise<BookingRow> {
  const row = await queryOne<{ status: string; check_out: string; timezone: string }>(
    "SELECT b.status, b.check_out, p.timezone FROM bookings b JOIN properties p ON p.id = b.property_id WHERE b.id = $1",
    [bookingId],
  );
  if (!row) throw ApiError.notFound("Booking");
  if (row.status !== "CONFIRMED") throw new ApiError(409, "INVALID_STATE", "Only confirmed bookings can be completed");
  if (row.check_out > todayIn(row.timezone, clockNow()))
    throw new ApiError(409, "INVALID_STATE", "A booking can be marked completed on or after its checkout date");
  return (await queryOne<BookingRow>(`UPDATE bookings SET status = 'COMPLETED' WHERE id = $1 AND status = 'CONFIRMED' RETURNING ${BOOKING_COLS}`, [bookingId]))!;
}

/** Mark confirmed bookings whose checkout date has passed as COMPLETED. */
export async function autoComplete(): Promise<number> {
  const r = await pool().query("UPDATE bookings SET status = 'COMPLETED' WHERE status = 'CONFIRMED' AND check_out <= $1", [todayIn("Asia/Dhaka", clockNow())]);
  return r.rowCount ?? 0;
}
