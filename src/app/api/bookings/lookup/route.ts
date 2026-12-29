import { queryOne } from "@/server/db";
import { ApiError } from "@/server/errors";
import { body, bytes, optStr, route, str } from "@/server/route";
import { clientIp, enforce } from "@/server/security";
import { phoneKey, phoneKeySql } from "@/server/guest";

/** Guest status lookup: requires the reference AND the email or phone number of the booking (prevents enumeration). */
export const POST = route(async (req) => {
  const b = await body(req);
  const ip = clientIp(req.headers);
  if (ip) await enforce(`lookup:ip:${ip}`, 20, 600, "Too many attempts. Please wait a few minutes.");
  const reference = str(b, "reference").trim().toUpperCase();
  // `email` is what pages opened before phone numbers were accepted still send.
  const contact = (optStr(b, "contact") ?? str(b, "email")).trim().toLowerCase();
  if (!reference || !contact || bytes(reference) > 20 || bytes(contact) > 200) throw ApiError.badRequest("Enter your booking number, and your email or phone number.");
  const phone = !contact.includes("@") && contact.replace(/[^0-9]/g, "").length >= 8 ? phoneKey(contact) : null;
  const r = await queryOne(
    `SELECT b.reference, b.status, b.payment_status AS "paymentStatus", p.name AS "propertyName", p.slug AS "propertySlug",
            b.check_in AS "checkIn", b.check_out AS "checkOut", b.nights, b.guests, b.total_amount AS "totalAmount", b.currency
       FROM bookings b JOIN properties p ON p.id = b.property_id
      WHERE b.reference = $1 AND (b.guest_email = $2 OR ${phoneKeySql("b.guest_phone")} = $3)`,
    [reference, contact, phone],
  );
  if (!r) throw new ApiError(404, "NOT_FOUND", "We couldn't find a booking with that booking number and email or phone number.");
  return r;
});
