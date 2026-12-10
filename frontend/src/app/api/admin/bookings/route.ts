import { query, queryOne } from "@/server/db";
import { Errors } from "@/server/errors";
import { body, json, optStr, route, str, isUuid } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { audit } from "@/server/security";
import { DEFAULT_TZ, todayIn } from "@/server/dates";
import { ALL_STATUSES } from "@/server/booking/flow";
import { createBooking } from "@/server/booking/service";
import { bookingDto } from "@/server/booking/model";
import * as v from "@/server/validate";
import { ApiError } from "@/server/errors";

const FILTER = `WHERE ($1::text IS NULL OR b.reference ILIKE $1 OR b.guest_name ILIKE $1 OR b.guest_email ILIKE $1 OR b.guest_phone ILIKE $1)
    AND ($2::text IS NULL OR b.status = $2)
    AND ($3::uuid IS NULL OR b.property_id = $3)
    AND ($4 = 'all' OR ($4 = 'upcoming' AND b.check_out >= $5) OR ($4 = 'past' AND b.check_out < $5))`;

function intParam(sp: URLSearchParams, k: string): number | null {
  const s = sp.get(k);
  if (s === null) return null;
  if (!/^-?\d+$/.test(s)) throw ApiError.badRequest(`Failed to deserialize query string: ${k}: invalid digit found in string`);
  return Number(s);
}

export const GET = route(async (req) => {
  await requireAdmin(req);
  const sp = new URL(req.url).searchParams;
  const perPage = Math.min(100, Math.max(5, intParam(sp, "perPage") ?? 25));
  const page = Math.max(1, intParam(sp, "page") ?? 1);
  const qs = sp.get("q")?.trim();
  const search = qs ? `%${qs.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_")}%` : null;
  const st = sp.get("status");
  const status = st && ALL_STATUSES.includes(st) ? st : null;
  const pid = sp.get("propertyId");
  if (pid !== null && !isUuid(pid)) throw ApiError.badRequest("Failed to deserialize query string: propertyId: UUID parsing failed");
  const when = sp.get("when") ?? "all";
  const today = todayIn(DEFAULT_TZ);
  const args = [search, status, pid, when, today];
  const items = await query(
    `SELECT b.id, b.reference, b.property_id AS "propertyId", p.name AS "propertyName", b.check_in AS "checkIn", b.check_out AS "checkOut",
            b.nights, b.guests, b.guest_name AS "guestName", b.guest_email AS "guestEmail", b.guest_phone AS "guestPhone",
            b.total_amount AS "totalAmount", b.status, b.payment_status AS "paymentStatus", b.source, b.created_at AS "createdAt"
       FROM bookings b JOIN properties p ON p.id = b.property_id ${FILTER}
      ORDER BY CASE b.status WHEN 'PENDING_APPROVAL' THEN 0 WHEN 'PAYMENT_SUBMITTED' THEN 1 WHEN 'AWAITING_PAYMENT' THEN 2 ELSE 3 END,
               b.check_in DESC, b.created_at DESC
      LIMIT $6 OFFSET $7`, [...args, perPage, (page - 1) * perPage]);
  const { total } = (await queryOne<{ total: number }>(`SELECT count(*) AS total FROM bookings b ${FILTER}`, args))!;
  return { items, total, page, perPage };
});

export const POST = route(async (req) => {
  const u = await requireAdmin(req);
  const b = await body<Record<string, unknown>>(req);
  const propertyId = str(b, "propertyId");
  if (!isUuid(propertyId)) throw ApiError.badRequest("Invalid request body: propertyId: UUID parsing failed");
  const checkIn = str(b, "checkIn"), checkOut = str(b, "checkOut");
  if (typeof b.guests !== "number" || !Number.isInteger(b.guests)) throw ApiError.badRequest("Invalid request body: missing or invalid field `guests`");
  const guestName = str(b, "guestName"), guestEmail = str(b, "guestEmail"), guestPhone = str(b, "guestPhone");
  const notes = optStr(b, "internalNotes");
  const e = new Errors();
  const a = v.date(e, "checkIn", checkIn);
  const z = v.date(e, "checkOut", checkOut);
  v.intRange(e, "guests", b.guests, 1, 50);
  const input = {
    propertyId, checkIn: a ?? "", checkOut: z ?? "", guests: b.guests,
    guestName: v.text(e, "guestName", guestName, 2, 120), guestEmail: v.email(e, "guestEmail", guestEmail), guestPhone: v.phone(e, "guestPhone", guestPhone),
    guestMessage: null, internalNotes: v.optText(e, "internalNotes", notes, 4000), guestId: null, details: null,
  };
  e.finish();
  const booking = await createBooking(input, "ADMIN", true);
  await audit(u.id, "booking.created_by_admin", "Booking", booking.id, { reference: booking.reference }, null);
  return json(bookingDto(booking), { status: 201 });
});
