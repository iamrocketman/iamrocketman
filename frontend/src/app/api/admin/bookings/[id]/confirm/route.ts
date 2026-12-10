import { queryOne } from "@/server/db";
import { body, later, route, uuid } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { audit } from "@/server/security";
import { confirmWithoutPayment } from "@/server/booking/flow";
import { bookingDto } from "@/server/booking/model";
import { refreshStale } from "@/server/calendar/sync";
import { flags } from "@/server/admin/bookings";
import { bookingConfirmed } from "@/server/notify/templates";

export const POST = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  const id = uuid(p.id);
  const f = flags(await body(req));
  // Refresh external calendars first (best effort) so a just-made Airbnb booking is seen.
  const pid = await queryOne<{ property_id: string }>("SELECT property_id FROM bookings WHERE id = $1", [id]);
  if (pid) await refreshStale(pid.property_id, 5 * 60, 8000);
  const b = await confirmWithoutPayment(id);
  await audit(u.id, "booking.confirmed_without_payment", "Booking", id, null, null);
  if (f.notify) later(() => bookingConfirmed(b));
  return bookingDto(b);
});
