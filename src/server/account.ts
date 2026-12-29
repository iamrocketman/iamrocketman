import "server-only";
import { queryOne } from "./db";
import { ApiError, type Errors } from "./errors";
import { GUEST_COOKIE, cookieHeader } from "./auth";
import { GUEST_SESSION_TTL_SECS, MIN_PASSWORD, type GuestUser } from "./guest";
import { json } from "./route";
import { cancellationTerms, changeDto, checkInAt, openChange, lastChange } from "./booking/changes";
import { CHANGE_MIN_HOURS } from "@/lib/policy";

// Helpers for /api/account/*. A guest's bookings are those made
// while signed in (guest_id) plus any with the guest's verified email.

export const accepted = (message: string) => json({ message }, { status: 202 });

export function password(e: Errors, field: string, v: string) {
  if ([...v].length < MIN_PASSWORD) e.add(field, `Use at least ${MIN_PASSWORD} characters`);
  else if (Buffer.byteLength(v) > 200) e.add(field, "Must be at most 200 characters");
}

export const phoneInUse = () =>
  new ApiError(409, "PHONE_IN_USE", "This phone number already has an account. Please sign in with the email you used for it, or contact us.")
    .withField("phone");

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
    `SELECT ${SUMMARY_COLS}, b.id AS "_id", b.refund_due AS "refundDue", b.refund_sent_at AS "refundSentAt",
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
  const { _id, ...detail } = r as { _id: string; status: string } & Record<string, unknown>;
  return { ...detail, selfService: await selfService(_id, detail.status) };
}

/** Booking id of one of the guest's bookings (404 when it isn't theirs). */
export async function ownedBookingId(g: GuestUser, reference: string): Promise<string> {
  if (Buffer.byteLength(reference) > 20) throw ApiError.notFound("Booking");
  const r = await queryOne<{ id: string }>(`SELECT b.id FROM bookings b WHERE ${OWNED} AND b.reference = $3`, [g.id, g.email, reference.trim().toUpperCase()]);
  if (!r) throw ApiError.notFound("Booking");
  return r.id;
}

/** What the guest may do now (cancel, change dates), the refund they would get, and any open date change. */
async function selfService(id: string, status: string) {
  const paidStage = status === "CONFIRMED" || status === "PAYMENT_SUBMITTED";
  const [terms, at, open, last] = await Promise.all([
    paidStage ? cancellationTerms(id) : null, checkInAt(id), openChange(id), lastChange(id),
  ]);
  const pay = open?.status === "AWAITING_PAYMENT"
    ? await queryOne<{ bkash: string; nagad: string; upay: string; instructions: string }>(
        `SELECT bkash_number AS bkash, nagad_number AS nagad, upay_number AS upay, payment_instructions AS instructions FROM site_settings WHERE id = 1`)
    : null;
  return {
    checkInAt: at,
    hoursToCheckIn: terms?.hoursToCheckIn ?? null,
    canCancel: !!terms && terms.percent !== null,
    cancelPercent: terms?.percent ?? null,
    refundIfCancelled: terms?.refund ?? 0,
    paid: terms?.paid ?? 0,
    locked: !!terms && terms.locked,
    canChange: status === "CONFIRMED" && !!terms && terms.hoursToCheckIn >= CHANGE_MIN_HOURS && open?.status !== "PAYMENT_SUBMITTED",
    change: open ? { ...changeDto(open), payTo: pay } : null,
    lastChange: last && !open ? changeDto(last) : null,
  };
}
