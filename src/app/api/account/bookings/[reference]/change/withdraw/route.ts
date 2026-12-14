import { route } from "@/server/route";
import { audit, clientIp } from "@/server/security";
import { requireGuest } from "@/server/guest";
import { findDetail, ownedBookingId } from "@/server/account";
import { withdrawChange } from "@/server/booking/changes";

/** Drop a date change still waiting for payment: the held dates are freed, the booking keeps its dates. */
export const POST = route<{ reference: string }>(async (req, { reference }) => {
  const g = await requireGuest(req);
  const id = await ownedBookingId(g, reference);
  await withdrawChange(id);
  await audit(null, "booking.date_change_withdrawn", "Booking", id, { reference }, clientIp(req.headers));
  return findDetail(g, reference);
});
