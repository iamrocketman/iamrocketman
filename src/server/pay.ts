import "server-only";
import { queryOne } from "./db";
import { ApiError } from "./errors";
import { tokenHash } from "./auth";
import type { GuestUser } from "./guest";

// Guest payment page. Access needs the secret from the emailed link,
// or a signed-in guest account that owns the booking. Amounts always come from the booking.

export async function findPayable(reference: string, t: string | null, guest: GuestUser | null): Promise<string> {
  const invalid = () => new ApiError(404, "LINK_INVALID", "This payment link is not valid. Please use the latest link we emailed you.");
  if (Buffer.byteLength(reference) > 20) throw ApiError.notFound("Booking");
  const token = t?.trim();
  const r = await queryOne<{ id: string }>(
    `SELECT id FROM bookings
      WHERE reference = $1
        AND ((($2::text IS NOT NULL) AND pay_token_hash = $2)
          OR ($3::uuid IS NOT NULL AND (guest_id = $3 OR guest_email = $4)))`,
    [reference.trim().toUpperCase(), token && token.length <= 200 ? tokenHash(token) : null, guest?.id ?? null, guest?.email ?? null],
  );
  // Same answer for a wrong link and a missing booking.
  if (!r) throw invalid();
  return r.id;
}

export async function payInfo(id: string) {
  return queryOne(
    `SELECT b.reference, b.status, p.name AS "propertyName", b.guest_name AS "guestName", b.check_in AS "checkIn", b.check_out AS "checkOut",
            b.nights, b.guests, b.total_amount AS "totalAmount", b.total_amount + b.discount_amount AS "originalAmount",
            b.discount_amount AS "discountAmount", b.coupon_code AS "couponCode", b.deposit_amount AS "depositAmount",
            b.balance_amount AS "balanceAmount", b.payment_expires_at AS "paymentExpiresAt",
            st.bkash_number AS "bkashNumber", st.nagad_number AS "nagadNumber", st.upay_number AS "upayNumber", st.payment_instructions AS "paymentInstructions",
            CASE WHEN st.bkash_qr IS NOT NULL THEN 'data:' || st.bkash_qr_type || ';base64,' || translate(encode(st.bkash_qr, 'base64'), E'\\n', '') END AS "bkashQr",
            (SELECT pm.trx_id FROM payments pm WHERE pm.booking_id = b.id AND pm.review = 'SUBMITTED' ORDER BY pm.created_at DESC LIMIT 1) AS "submittedTrxId"
       FROM bookings b JOIN properties p ON p.id = b.property_id CROSS JOIN site_settings st
      WHERE b.id = $1 AND st.id = 1`,
    [id],
  );
}
