import "server-only";
import type { PoolClient } from "pg";
import { query, queryOne, tx, pool, type Db } from "../db";
import { ApiError } from "../errors";
import { newToken, tokenHash } from "../auth";
import { findConflicts, lockPropertyCalendar } from "./availability";
import { expireStaleHolds, unavailableError } from "./service";
import { BOOKING_COLS, type BookingRow } from "./model";

// The approval and payment flow. Every step is a conditional
// update (... WHERE id = $1 AND status = <expected>): if the booking has moved on, nothing
// changes and the caller gets 409 ALREADY_HANDLED, so a step can never apply twice.
//
//   PENDING_APPROVAL --approve--> AWAITING_PAYMENT --guest pays--> PAYMENT_SUBMITTED --verify--> CONFIRMED

export const ALL_STATUSES = ["PENDING_APPROVAL", "AWAITING_PAYMENT", "PAYMENT_SUBMITTED", "CONFIRMED", "REJECTED", "CANCELLED", "COMPLETED"];
/** How long a guest has to send payment after approval. */
export const PAY_WINDOW_HOURS = 6;

export function statusLabel(s: string): string {
  return (
    ({
      PENDING_APPROVAL: "waiting for approval", AWAITING_PAYMENT: "approved, waiting for payment",
      PAYMENT_SUBMITTED: "payment submitted, waiting for verification", CONFIRMED: "confirmed", REJECTED: "rejected",
      CANCELLED: "cancelled", COMPLETED: "completed",
    } as Record<string, string>)[s] ?? "changed"
  );
}

export function alreadyHandled(status: string): ApiError {
  return new ApiError(409, "ALREADY_HANDLED", `This booking was already handled. It is now ${statusLabel(status)}.`).withData({ status });
}

async function currentStatus(db: Db, id: string): Promise<string> {
  const r = await queryOne<{ status: string }>("SELECT status FROM bookings WHERE id = $1", [id], db);
  if (!r) throw ApiError.notFound("Booking");
  return r.status;
}

async function stale(db: Db, id: string): Promise<ApiError> {
  return alreadyHandled(await currentStatus(db, id));
}

function overlap(e: unknown): unknown {
  return (e as { code?: string })?.code === "23P01" ? unavailableError("Those dates are already held by another booking.", []) : e;
}

async function withOverlap<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  try {
    return await tx(fn);
  } catch (e) {
    throw overlap(e);
  }
}

async function propertyOf(id: string): Promise<string> {
  const r = await queryOne<{ property_id: string }>("SELECT property_id FROM bookings WHERE id = $1", [id]);
  if (!r) throw ApiError.notFound("Booking");
  return r.property_id;
}

export type Approved = { booking: BookingRow; payToken: string };

/** Approve a request: re-check every calendar under the lock, hold the dates, give PAY_WINDOW_HOURS to pay. */
export async function approve(id: string): Promise<Approved> {
  const propertyId = await propertyOf(id);
  return withOverlap(async (c) => {
    await lockPropertyCalendar(propertyId, c);
    await expireStaleHolds(c, propertyId);
    const status = await currentStatus(c, id);
    if (status !== "PENDING_APPROVAL") throw alreadyHandled(status);
    const { check_in, check_out } = (await queryOne<{ check_in: string; check_out: string }>("SELECT check_in, check_out FROM bookings WHERE id = $1", [id], c))!;
    const conflicts = await findConflicts(propertyId, check_in, check_out, id, c);
    if (conflicts.length) throw unavailableError(`Not approved: the dates clash with ${conflicts.map((x) => x.label).join("; ")}`, conflicts);
    const payToken = newToken();
    const b = await queryOne<BookingRow>(
      `UPDATE bookings SET status = 'AWAITING_PAYMENT', approved_at = now(),
              payment_expires_at = now() + make_interval(hours => $2), pay_token_hash = $3
        WHERE id = $1 AND status = 'PENDING_APPROVAL' RETURNING ${BOOKING_COLS}`,
      [id, PAY_WINDOW_HOURS, tokenHash(payToken)], c);
    if (!b) throw await stale(c, id);
    return { booking: b, payToken };
  });
}

/** Confirm without an online payment (the guest paid in cash or another way). */
export async function confirmWithoutPayment(id: string): Promise<BookingRow> {
  const propertyId = await propertyOf(id);
  return withOverlap(async (c) => {
    await lockPropertyCalendar(propertyId, c);
    await expireStaleHolds(c, propertyId);
    const r = (await queryOne<{ status: string; check_in: string; check_out: string }>("SELECT status, check_in, check_out FROM bookings WHERE id = $1", [id], c))!;
    if (r.status !== "PENDING_APPROVAL" && r.status !== "AWAITING_PAYMENT") throw alreadyHandled(r.status);
    const conflicts = await findConflicts(propertyId, r.check_in, r.check_out, id, c);
    if (conflicts.length) throw unavailableError(`Cannot confirm: the dates clash with ${conflicts.map((x) => x.label).join("; ")}`, conflicts);
    const b = await queryOne<BookingRow>(
      `UPDATE bookings SET status = 'CONFIRMED', confirmed_at = now(), approved_at = COALESCE(approved_at, now())
        WHERE id = $1 AND status IN ('PENDING_APPROVAL','AWAITING_PAYMENT') RETURNING ${BOOKING_COLS}`, [id], c);
    if (!b) throw await stale(c, id);
    return b;
  });
}

const blankToNull = (r: string | null | undefined) => (r && r.trim() ? r : null);

/** Turn down a request that is still waiting for approval. */
export async function reject(id: string, reason: string | null): Promise<BookingRow> {
  const b = await queryOne<BookingRow>(
    `UPDATE bookings SET status = 'REJECTED', rejected_at = now(), cancelled_at = now(), cancel_reason = $2
      WHERE id = $1 AND status = 'PENDING_APPROVAL' RETURNING ${BOOKING_COLS}`, [id, blankToNull(reason)]);
  if (!b) throw await stale(pool(), id);
  return b;
}

/** Cancel a booking at any active stage (frees its dates). */
export async function cancel(id: string, reason: string | null): Promise<BookingRow> {
  const b = await queryOne<BookingRow>(
    `UPDATE bookings SET status = 'CANCELLED', cancelled_at = now(), cancel_reason = $2
      WHERE id = $1 AND status IN ('PENDING_APPROVAL','AWAITING_PAYMENT','PAYMENT_SUBMITTED','CONFIRMED') RETURNING ${BOOKING_COLS}`,
    [id, blankToNull(reason)]);
  if (!b) throw await stale(pool(), id);
  return b;
}

export type PaymentSubmission = { method: string; senderNumber: string; trxId: string };

/** The guest reports a bKash/Nagad/Upay payment. The amount is the booking's deposit, never a client number. */
export async function submitPayment(id: string, p: PaymentSubmission): Promise<BookingRow> {
  return tx(async (c) => {
    const b = await queryOne<BookingRow>(
      `UPDATE bookings SET status = 'PAYMENT_SUBMITTED'
        WHERE id = $1 AND status = 'AWAITING_PAYMENT' AND payment_expires_at > now() RETURNING ${BOOKING_COLS}`, [id], c);
    if (!b) {
      const status = await currentStatus(c, id);
      throw status === "AWAITING_PAYMENT"
        ? new ApiError(409, "PAYMENT_WINDOW_CLOSED", "The time to pay for this booking has passed. Please contact us.")
        : alreadyHandled(status);
    }
    try {
      await c.query(
        `INSERT INTO payments (booking_id, amount, currency, method, status, kind, trx_id, sender_number, review)
         VALUES ($1, $2, $3, $4, 'UNPAID', 'DEPOSIT', $5, $6, 'SUBMITTED')`,
        [id, b.deposit_amount, b.currency, p.method, p.trxId, p.senderNumber]);
    } catch (e) {
      if ((e as { code?: string }).code === "23505")
        throw new ApiError(409, "DUPLICATE_TRX_ID", "This transaction ID has already been used. Please check it and try again.").withField("trxId");
      throw e;
    }
    return b;
  });
}

/** Sum of payments the host has verified. */
export async function verifiedPaid(db: Db, id: string): Promise<number> {
  return (await queryOne<{ s: number }>("SELECT COALESCE(sum(amount), 0)::bigint AS s FROM payments WHERE booking_id = $1 AND review = 'VERIFIED'", [id], db))!.s;
}

export async function recomputePaymentStatus(db: Db, id: string): Promise<string> {
  const paid = await verifiedPaid(db, id);
  const r = (await queryOne<{ total_amount: number; refunds: boolean }>(
    `SELECT b.total_amount, EXISTS(SELECT 1 FROM payments p WHERE p.booking_id = b.id AND p.review = 'VERIFIED' AND p.amount < 0) AS refunds
       FROM bookings b WHERE b.id = $1`, [id], db))!;
  const status = paid <= 0 ? (r.refunds ? "REFUNDED" : "UNPAID") : paid >= r.total_amount ? "PAID" : "PARTIALLY_PAID";
  await query("UPDATE bookings SET payment_status = $2 WHERE id = $1", [id, status], db);
  return status;
}

const selectBooking = (db: Db, id: string) => queryOne<BookingRow>(`SELECT ${BOOKING_COLS} FROM bookings WHERE id = $1`, [id], db) as Promise<BookingRow>;

/**
 * The money has arrived: confirm the booking. `by` is the host, or null when the wallet's SMS matched;
 * then `trxId` names the payment that was checked, in case the guest has sent another one since.
 */
export async function verifyPayment(id: string, by: string | null, trxId: string | null = null): Promise<BookingRow> {
  return tx(async (c) => {
    const b = await queryOne(`UPDATE bookings SET status = 'CONFIRMED', confirmed_at = now() WHERE id = $1 AND status = 'PAYMENT_SUBMITTED' RETURNING id`, [id], c);
    if (!b) throw await stale(c, id);
    const paid = await c.query(
      `UPDATE payments SET review = 'VERIFIED', status = 'PAID', verified_at = now(), verified_by = $2, paid_at = now()
        WHERE booking_id = $1 AND review = 'SUBMITTED' AND ($3::text IS NULL OR trx_id = $3)`, [id, by, trxId]);
    if (trxId && !paid.rowCount) throw alreadyHandled("PAYMENT_SUBMITTED"); // rolls back
    await recomputePaymentStatus(c, id);
    return selectBooking(c, id);
  });
}

/** The money didn't arrive: back to waiting for payment, with a fresh window and a new link. */
export async function rejectPayment(id: string): Promise<Approved> {
  return tx(async (c) => {
    const payToken = newToken();
    const b = await queryOne<BookingRow>(
      `UPDATE bookings SET status = 'AWAITING_PAYMENT', payment_expires_at = now() + make_interval(hours => $2), pay_token_hash = $3
        WHERE id = $1 AND status = 'PAYMENT_SUBMITTED' RETURNING ${BOOKING_COLS}`, [id, PAY_WINDOW_HOURS, tokenHash(payToken)], c);
    if (!b) throw await stale(c, id);
    await c.query("UPDATE payments SET review = 'REJECTED', updated_at = now() WHERE booking_id = $1 AND review = 'SUBMITTED'", [id]);
    return { booking: b, payToken };
  });
}

/** Record the remaining balance as received (amount computed here). */
export async function recordBalance(id: string, by: string, method: string): Promise<[BookingRow, number]> {
  return tx(async (c) => {
    const row = await queryOne<{ status: string; total_amount: number }>("SELECT status, total_amount FROM bookings WHERE id = $1 FOR UPDATE", [id], c);
    if (!row) throw ApiError.notFound("Booking");
    if (row.status !== "CONFIRMED" && row.status !== "COMPLETED")
      throw new ApiError(409, "INVALID_STATE", `The booking is ${statusLabel(row.status)}, so no balance is due.`).withData({ status: row.status });
    const due = row.total_amount - (await verifiedPaid(c, id));
    if (due <= 0) throw new ApiError(409, "ALREADY_HANDLED", "The balance has already been received.").withData({ status: row.status });
    await c.query(
      `INSERT INTO payments (booking_id, amount, method, status, kind, review, verified_at, verified_by, paid_at)
       VALUES ($1, $2, $3, 'PAID', 'BALANCE', 'VERIFIED', now(), $4, now())`, [id, due, method, by]);
    await recomputePaymentStatus(c, id);
    return [await selectBooking(c, id), due];
  });
}

/** Replace the guest's payment link. Only while waiting for payment; the old link stops working. */
export async function newPayLink(id: string): Promise<Approved> {
  const payToken = newToken();
  const b = await queryOne<BookingRow>(
    `UPDATE bookings SET pay_token_hash = $2 WHERE id = $1 AND status = 'AWAITING_PAYMENT' RETURNING ${BOOKING_COLS}`, [id, tokenHash(payToken)]);
  if (!b) throw alreadyHandled(await currentStatus(pool(), id));
  return { booking: b, payToken };
}
