import "server-only";
import { queryOne } from "./db";
import { ApiError, type Errors } from "./errors";
import { phone } from "./validate";
import { GUEST_COOKIE, cookieHeader } from "./auth";
import { GUEST_SESSION_TTL_SECS, MIN_PASSWORD, type GuestUser } from "./guest";
import { json } from "./route";

// Helpers for /api/account/* (backend/src/http/account.rs). A guest's bookings are those made
// while signed in (guest_id) plus any with the guest's verified email.

export const accepted = (message: string) => json({ message }, { status: 202 });

export function password(e: Errors, field: string, v: string) {
  if ([...v].length < MIN_PASSWORD) e.add(field, `Use at least ${MIN_PASSWORD} characters`);
  else if (Buffer.byteLength(v) > 200) e.add(field, "Must be at most 200 characters");
}

export function optPhone(e: Errors, field: string, v: string | null): string {
  const s = v?.trim();
  return s ? phone(e, field, s) : "";
}

export const publicGuest = (g: Pick<GuestUser, "id" | "email" | "name" | "phone">) => ({ id: g.id, email: g.email, name: g.name, phone: g.phone });

export async function signedIn(token: string, guestId: string) {
  const g = (await queryOne<{ id: string; email: string; name: string; phone: string }>("SELECT id, email, name, phone FROM guests WHERE id = $1", [guestId]))!;
  return json(publicGuest(g), { headers: { "set-cookie": cookieHeader(GUEST_COOKIE, token, GUEST_SESSION_TTL_SECS) } });
}

export const invalidLink = () => new ApiError(400, "INVALID_TOKEN", "This link is invalid or has expired. Please request a new one.");

/** SQL: booking b belongs to the guest ($1 = id, $2 = verified email). */
export const OWNED = "(b.guest_id = $1 OR b.guest_email = $2)";

export const SUMMARY_COLS = `b.reference, b.status, b.payment_status AS "paymentStatus", p.name AS "propertyName", p.slug AS "propertySlug",
  (SELECT '/api/images/' || i.id FROM property_images i WHERE i.property_id = p.id ORDER BY i.sort_order, i.created_at LIMIT 1) AS "coverImageUrl",
  b.check_in AS "checkIn", b.check_out AS "checkOut", b.nights, b.guests, b.total_amount AS "totalAmount", b.currency, b.created_at AS "createdAt"`;

export async function findDetail(g: GuestUser, reference: string) {
  const r = await queryOne(
    `SELECT ${SUMMARY_COLS},
            b.guest_name AS "guestName", b.guest_phone AS "guestPhone", b.guest_message AS "guestMessage", b.nightly_rate AS "nightlyRate",
            b.subtotal, b.cleaning_fee AS "cleaningFee", p.check_in_time AS "checkInTime", p.check_out_time AS "checkOutTime", p.house_rules AS "houseRules",
            COALESCE(NULLIF(p.approx_location, ''), p.area || ', ' || p.city) AS location,
            CASE WHEN b.status IN ('CONFIRMED','COMPLETED') THEN NULLIF(p.address_line, '') END AS address,
            (b.status IN ('PENDING_APPROVAL','AWAITING_PAYMENT','PAYMENT_SUBMITTED') AND p.address_line <> '' AND p.address_line <> p.approx_location) AS "addressAfterConfirmation",
            CASE WHEN b.status IN ('CONFIRMED','COMPLETED') THEN p.latitude END AS latitude,
            CASE WHEN b.status IN ('CONFIRMED','COMPLETED') THEN p.longitude END AS longitude,
            b.confirmed_at AS "confirmedAt", b.cancelled_at AS "cancelledAt", b.cancel_reason AS "cancelReason",
            b.deposit_amount AS "depositAmount", b.balance_amount AS "balanceAmount",
            (SELECT COALESCE(sum(pm.amount), 0)::bigint FROM payments pm WHERE pm.booking_id = b.id AND pm.review = 'VERIFIED') AS "amountPaid",
            CASE WHEN b.status = 'AWAITING_PAYMENT' THEN b.payment_expires_at END AS "paymentExpiresAt"
       FROM bookings b JOIN properties p ON p.id = b.property_id
      WHERE ${OWNED} AND b.reference = $3`,
    [g.id, g.email, reference.trim().toUpperCase()],
  );
  if (!r) throw ApiError.notFound("Booking");
  return r;
}
