import "server-only";
import { query, queryOne } from "./db";
import { ApiError } from "./errors";
import { newToken, tokenHash } from "./auth";
import { BOOKING_COLS, type BookingRow } from "./booking/model";
import type { GuestUser } from "./guest";

// Guest reviews. Two hours after checkout the guest gets an email with a private link
// (/review/{reference}?t=...). A signed-in guest who owns the booking can use the page too.
// Reviews from guests arrive unpublished; the host publishes them in Admin > Reviews.

/** Stays that ended at least REVIEW_EMAIL_H hours ago get a request; older than this are left alone. */
export const REVIEW_REQUEST_WINDOW_DAYS = 14;
export const REVIEW_EMAIL_H = 2;
const CHECK_OUT_AT = "((b.check_out + p.check_out_time::time) AT TIME ZONE p.timezone)";

export async function findReviewable(reference: string, t: string | null, guest: GuestUser | null): Promise<string> {
  if (Buffer.byteLength(reference) > 20) throw ApiError.notFound("Booking");
  const token = t?.trim();
  const r = await queryOne<{ id: string }>(
    `SELECT id FROM bookings
      WHERE reference = $1 AND status IN ('CONFIRMED', 'COMPLETED')
        AND ((($2::text IS NOT NULL) AND review_token_hash = $2)
          OR ($3::uuid IS NOT NULL AND (guest_id = $3 OR guest_email = $4)))`,
    [reference.trim().toUpperCase(), token && token.length <= 200 ? tokenHash(token) : null, guest?.id ?? null, guest?.email ?? null],
  );
  // Same answer for a wrong link and a missing booking.
  if (!r) throw new ApiError(404, "LINK_INVALID", "This review link is not valid. Please use the link in our email.");
  return r.id;
}

export async function reviewInfo(id: string) {
  return queryOne(
    `SELECT b.reference, p.name AS "propertyName", split_part(trim(b.guest_name), ' ', 1) AS "guestFirstName",
            b.check_in AS "checkIn", b.check_out AS "checkOut", (b.check_out <= (now() AT TIME ZONE 'Asia/Dhaka')::date) AS "stayEnded",
            EXISTS (SELECT 1 FROM reviews r WHERE r.booking_id = b.id) AS "submitted"
       FROM bookings b JOIN properties p ON p.id = b.property_id WHERE b.id = $1`,
    [id],
  );
}

/** Claim stays that ended two hours ago or more and have no request yet; each gets a fresh link secret. */
export async function claimReviewRequests(): Promise<{ booking: BookingRow; token: string }[]> {
  const due = await query<{ id: string }>(
    `SELECT b.id FROM bookings b JOIN properties p ON p.id = b.property_id
      WHERE b.status IN ('CONFIRMED', 'COMPLETED') AND b.review_requested_at IS NULL
        AND now() >= ${CHECK_OUT_AT} + make_interval(hours => ${REVIEW_EMAIL_H})
        AND b.check_out >= (now() AT TIME ZONE 'Asia/Dhaka')::date - $1::int
        AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.booking_id = b.id)
      LIMIT 50`,
    [REVIEW_REQUEST_WINDOW_DAYS]);
  const out: { booking: BookingRow; token: string }[] = [];
  for (const { id } of due) {
    const token = newToken();
    const b = await queryOne<BookingRow>(
      `UPDATE bookings SET review_requested_at = now(), review_token_hash = $2
        WHERE id = $1 AND review_requested_at IS NULL RETURNING ${BOOKING_COLS}`, [id, tokenHash(token)]);
    if (b) out.push({ booking: b, token });
  }
  return out;
}
