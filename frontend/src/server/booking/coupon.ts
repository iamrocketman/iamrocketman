import "server-only";
import type { PoolClient } from "pg";
import { queryOne, tx } from "../db";
import { ApiError } from "../errors";
import { alreadyHandled } from "./flow";
import { splitDeposit } from "./rules";
import { BOOKING_COLS, type BookingRow } from "./model";

// Coupon codes (backend/src/booking/coupon.rs). Applied on the payment page before paying; the
// discount comes off the total (and so the deposit and balance), all worked out here.

/** Trimmed, upper-case, no inner spaces. */
export function normalise(code: string): string {
  return code.replace(/\s+/g, "").toUpperCase();
}

export function validCode(code: string): boolean {
  return code.length >= 3 && code.length <= 30 && /^[A-Za-z0-9_-]+$/.test(code);
}

/** Taka off `base`. Never takes the total below ৳1 (payments can't be zero). */
export function discount(kind: string, value: number, base: number): number {
  const raw = kind === "PERCENT" ? Math.trunc((base * Math.min(100, Math.max(0, value))) / 100) : Math.max(0, value);
  return Math.min(raw, Math.max(base - 1, 0));
}

const bad = (msg: string) => new ApiError(422, "COUPON_INVALID", msg).withField("couponCode");

async function lockPayable(c: PoolClient, id: string): Promise<{ base: number; nights: number }> {
  const r = await queryOne<{ status: string; total_amount: number; discount_amount: number; nights: number; open: boolean; paid: boolean }>(
    `SELECT status, total_amount, discount_amount, nights, payment_expires_at > now() AS open,
            EXISTS (SELECT 1 FROM payments p WHERE p.booking_id = b.id AND p.review IN ('SUBMITTED', 'VERIFIED')) AS paid
       FROM bookings b WHERE id = $1 FOR UPDATE`, [id], c);
  if (!r) throw ApiError.notFound("Booking");
  if (r.status !== "AWAITING_PAYMENT" || r.paid) throw alreadyHandled(r.status);
  if (!r.open) throw new ApiError(409, "PAYMENT_WINDOW_CLOSED", "The time to pay for this booking has passed. Please contact us.");
  return { base: r.total_amount + r.discount_amount, nights: r.nights };
}

async function setPrice(c: PoolClient, id: string, base: number, nights: number, disc: number, coupon: [string, string] | null): Promise<BookingRow> {
  const total = base - disc;
  const [deposit, balance] = splitDeposit(total, nights);
  return (await queryOne<BookingRow>(
    `UPDATE bookings SET total_amount = $2, deposit_amount = $3, balance_amount = $4, discount_amount = $5,
            coupon_id = $6, coupon_code = $7, updated_at = now()
      WHERE id = $1 RETURNING ${BOOKING_COLS}`,
    [id, total, deposit, balance, disc, coupon?.[0] ?? null, coupon?.[1] ?? null], c))!;
}

/** Apply (or replace) the coupon on an approved, unpaid booking. */
export async function applyCoupon(id: string, raw: string): Promise<BookingRow> {
  const code = normalise(raw);
  if (!validCode(code)) throw bad("Enter the coupon code exactly as you received it");
  return tx(async (c) => {
    const { base, nights } = await lockPayable(c, id);
    // Lock the coupon so two guests can't both take its last use.
    const cp = await queryOne<{ id: string; kind: string; value: number; max_uses: number | null; active: boolean; expired: boolean }>(
      `SELECT id, kind, value, max_uses, active, expires_at IS NOT NULL AND expires_at <= now() AS expired
         FROM coupons WHERE code = $1 FOR UPDATE`, [code], c);
    if (!cp || !cp.active) throw bad("This coupon code is not valid");
    if (cp.expired) throw bad("This coupon code has expired");
    if (cp.max_uses !== null) {
      const { used } = (await queryOne<{ used: number }>(
        "SELECT count(*)::int AS used FROM bookings WHERE coupon_id = $1 AND id <> $2 AND status NOT IN ('REJECTED', 'CANCELLED')", [cp.id, id], c))!;
      if (used >= cp.max_uses) throw bad("This coupon code has already been used up");
    }
    return setPrice(c, id, base, nights, discount(cp.kind, cp.value, base), [cp.id, code]);
  });
}

/** Take the coupon off again (back to the full price). */
export async function removeCoupon(id: string): Promise<BookingRow> {
  return tx(async (c) => {
    const { base, nights } = await lockPayable(c, id);
    return setPrice(c, id, base, nights, 0, null);
  });
}
