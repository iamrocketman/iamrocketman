import { queryOne } from "@/server/db";
import { ApiError } from "@/server/errors";
import { body, bytes, route, str } from "@/server/route";
import { clientIp, enforce } from "@/server/security";

/** Guest status lookup: requires reference AND email (prevents enumeration). */
export const POST = route(async (req) => {
  const b = await body(req);
  const ip = clientIp(req.headers);
  if (ip) await enforce(`lookup:ip:${ip}`, 20, 600, "Too many attempts. Please wait a few minutes.");
  const reference = str(b, "reference").trim().toUpperCase();
  const email = str(b, "email").trim().toLowerCase();
  if (!reference || !email || bytes(reference) > 20 || bytes(email) > 200) throw ApiError.badRequest("Enter your booking reference and email.");
  const r = await queryOne(
    `SELECT b.reference, b.status, b.payment_status AS "paymentStatus", p.name AS "propertyName", p.slug AS "propertySlug",
            b.check_in AS "checkIn", b.check_out AS "checkOut", b.nights, b.guests, b.total_amount AS "totalAmount", b.currency
       FROM bookings b JOIN properties p ON p.id = b.property_id WHERE b.reference = $1 AND b.guest_email = $2`,
    [reference, email],
  );
  if (!r) throw new ApiError(404, "NOT_FOUND", "We couldn't find a booking with that reference and email.");
  return r;
});
