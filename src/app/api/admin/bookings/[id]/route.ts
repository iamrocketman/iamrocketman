import { query, queryOne } from "@/server/db";
import { ApiError, Errors } from "@/server/errors";
import { body, route, uuid } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { audit } from "@/server/security";
import { findConflicts } from "@/server/booking/availability";
import { BOOKING_COLS, bookingDto, type BookingRow } from "@/server/booking/model";
import { loadBooking, PAYMENT_COLS } from "@/server/admin/bookings";
import * as v from "@/server/validate";
import { changeDto, openChange } from "@/server/booking/changes";

export const GET = route<{ id: string }>(async (req, p) => {
  await requireAdmin(req);
  const id = uuid(p.id);
  const b = await loadBooking(id);
  const prop = (await queryOne<{ name: string; slug: string }>("SELECT name, slug FROM properties WHERE id = $1", [b.property_id]))!;
  const payments = await query<{ review: string; amount: number }>(`SELECT ${PAYMENT_COLS} FROM payments WHERE booking_id = $1 ORDER BY created_at`, [id]);
  // Only money the host has verified counts as received.
  const amountPaid = payments.filter((x) => x.review === "VERIFIED").reduce((s, x) => s + x.amount, 0);
  const auditLog = await query(
    `SELECT a.action, u.email AS actor, a.details, a.created_at AS "createdAt"
       FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
      WHERE a.entity_type = 'Booking' AND a.entity_id = $1 ORDER BY a.created_at DESC LIMIT 100`, [id]);
  const conflicts = ["CANCELLED", "REJECTED", "COMPLETED"].includes(b.status) ? [] : await findConflicts(b.property_id, b.check_in, b.check_out, b.id);
  const overlappingPending = (await query<{ reference: string }>(
    "SELECT reference FROM bookings WHERE property_id = $1 AND id <> $2 AND status = 'PENDING_APPROVAL' AND check_in < $4 AND check_out > $3",
    [b.property_id, b.id, b.check_in, b.check_out])).map((r) => r.reference);
  const guestDetails = await queryOne(
    `SELECT home_address AS "homeAddress", emergency_name AS "emergencyName", emergency_phone AS "emergencyPhone", other_adults AS "otherAdults",
            terms_text AS "termsText", terms_accepted_at AS "termsAcceptedAt", id_photo IS NOT NULL AS "hasIdPhoto", id_photo_purged_at AS "idPhotoPurgedAt"
       FROM booking_guest_details WHERE booking_id = $1`, [b.id]);
  const open = await openChange(b.id);
  return {
    booking: bookingDto(b), propertyName: prop.name, propertySlug: prop.slug, payments, amountPaid, conflicts, overlappingPending, guestDetails, auditLog,
    change: open ? changeDto(open) : null,
  };
});

const PAYMENT_STATUSES = ["UNPAID", "PARTIALLY_PAID", "PAID", "REFUNDED"];

export const PATCH = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  const id = uuid(p.id);
  const b = await body<Record<string, unknown>>(req);
  const s = (k: string): string | null => {
    const x = b?.[k];
    if (x === undefined || x === null) return null;
    if (typeof x !== "string") throw ApiError.badRequest(`Invalid request body: invalid field \`${k}\``);
    return x;
  };
  const cur = await loadBooking(id);
  const e = new Errors();
  const nameIn = s("guestName"), emailIn = s("guestEmail"), phoneIn = s("guestPhone"), notesIn = s("internalNotes"), ps = s("paymentStatus");
  const name = nameIn === null ? null : v.text(e, "guestName", nameIn, 2, 120);
  const email = emailIn === null ? null : v.email(e, "guestEmail", emailIn);
  const phone = phoneIn === null ? null : v.phone(e, "guestPhone", phoneIn);
  const notes = notesIn === null ? null : v.text(e, "internalNotes", notesIn, 0, 4000);
  let guests: number | null = null;
  if (b?.guests !== undefined && b?.guests !== null) {
    if (typeof b.guests !== "number" || !Number.isInteger(b.guests)) throw ApiError.badRequest("Invalid request body: invalid field `guests`");
    guests = b.guests;
    const { max_guests } = (await queryOne<{ max_guests: number }>("SELECT max_guests FROM properties WHERE id = $1", [cur.property_id]))!;
    v.intRange(e, "guests", guests, 1, max_guests);
  }
  if (ps !== null && !PAYMENT_STATUSES.includes(ps)) e.add("paymentStatus", "Invalid payment status");
  e.finish();
  const out = (await queryOne<BookingRow>(
    `UPDATE bookings SET guest_name = COALESCE($2, guest_name), guest_email = COALESCE($3, guest_email), guest_phone = COALESCE($4, guest_phone),
         guests = COALESCE($5, guests), internal_notes = COALESCE($6, internal_notes), payment_status = COALESCE($7, payment_status)
      WHERE id = $1 RETURNING ${BOOKING_COLS}`, [id, name, email, phone, guests, notes, ps]))!;
  await audit(u.id, "booking.updated", "Booking", id, null, null);
  return bookingDto(out);
});
