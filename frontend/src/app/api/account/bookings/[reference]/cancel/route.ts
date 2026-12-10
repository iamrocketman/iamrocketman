import { queryOne } from "@/server/db";
import { ApiError } from "@/server/errors";
import { route, later } from "@/server/route";
import { audit, clientIp } from "@/server/security";
import { requireGuest } from "@/server/guest";
import { findDetail, OWNED } from "@/server/account";
import { BOOKING_COLS, type BookingRow } from "@/server/booking/model";
import { bookingWithdrawn } from "@/server/notify/templates";

/** Withdraw a request that is waiting for approval or for payment. Once paid, the host handles changes. */
export const POST = route<{ reference: string }>(async (req, { reference: raw }) => {
  const g = await requireGuest(req);
  if (Buffer.byteLength(raw) > 20) throw ApiError.notFound("Booking");
  const reference = raw.trim().toUpperCase();
  // Ownership and status are checked in the same statement that changes the row.
  const b = await queryOne<BookingRow>(
    `UPDATE bookings b SET status = 'CANCELLED', cancelled_at = now(), cancel_reason = 'Withdrawn by guest', updated_at = now()
      WHERE ${OWNED} AND b.reference = $3 AND b.status IN ('PENDING_APPROVAL','AWAITING_PAYMENT')
     RETURNING ${BOOKING_COLS}`, [g.id, g.email, reference]);
  if (!b) {
    // Distinguish "not yours / doesn't exist" from "yours but not pending".
    const current = (await findDetail(g, reference)) as { status: string };
    throw new ApiError(409, "NOT_CANCELLABLE", current.status === "CANCELLED" || current.status === "REJECTED"
      ? "This booking is already closed."
      : "Requests can be withdrawn online until you pay. Please contact us to change a paid or confirmed booking.");
  }
  await audit(null, "booking.cancelled_by_guest", "Booking", b.id, { reference: b.reference, guestId: g.id }, clientIp(req.headers));
  later(() => bookingWithdrawn(b));
  return findDetail(g, reference);
});
