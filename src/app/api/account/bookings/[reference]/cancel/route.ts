import { queryOne } from "@/server/db";
import { ApiError } from "@/server/errors";
import { route, later } from "@/server/route";
import { audit, clientIp, enforce } from "@/server/security";
import { requireGuest } from "@/server/guest";
import { findDetail, OWNED, ownedBookingId } from "@/server/account";
import { BOOKING_COLS, type BookingRow } from "@/server/booking/model";
import { guestCancel } from "@/server/booking/changes";
import { bookingWithdrawn, guestCancelled } from "@/server/notify/templates";

/**
 * Cancel from the guest's account. A request not yet paid is simply withdrawn. A paid or confirmed
 * booking is cancelled under the refund policy (src/lib/policy.ts): locked in the last 24 hours.
 */
export const POST = route<{ reference: string }>(async (req, { reference: raw }) => {
  const g = await requireGuest(req);
  const id = await ownedBookingId(g, raw);
  await enforce(`guest:cancel:${g.id}`, 10, 3600, "Too many attempts. Please wait and try again.");
  const reference = raw.trim().toUpperCase();
  // Ownership and status are checked in the same statement that changes the row.
  const withdrawn = await queryOne<BookingRow>(
    `UPDATE bookings b SET status = 'CANCELLED', cancelled_at = now(), cancel_reason = 'Withdrawn by guest', updated_at = now()
      WHERE ${OWNED} AND b.reference = $3 AND b.status IN ('PENDING_APPROVAL','AWAITING_PAYMENT')
     RETURNING ${BOOKING_COLS}`, [g.id, g.email, reference]);
  if (withdrawn) {
    await audit(null, "booking.cancelled_by_guest", "Booking", withdrawn.id, { reference, guestId: g.id }, clientIp(req.headers));
    later(() => bookingWithdrawn(withdrawn));
    return findDetail(g, reference);
  }
  const current = (await findDetail(g, reference)) as { status: string };
  if (current.status === "CANCELLED" || current.status === "REJECTED" || current.status === "COMPLETED")
    throw new ApiError(409, "NOT_CANCELLABLE", "This booking is already closed.");
  const { booking, refund, percent } = await guestCancel(id);
  await audit(null, "booking.cancelled_by_guest", "Booking", id, { reference, guestId: g.id, refund, percent }, clientIp(req.headers));
  later(() => guestCancelled(booking, refund, percent));
  return findDetail(g, reference);
});
