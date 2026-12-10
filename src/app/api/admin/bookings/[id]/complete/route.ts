import { route, uuid } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { audit } from "@/server/security";
import { completeBooking } from "@/server/booking/service";
import { bookingDto } from "@/server/booking/model";

export const POST = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  const id = uuid(p.id);
  const b = await completeBooking(id);
  await audit(u.id, "booking.completed", "Booking", id, null, null);
  return bookingDto(b);
});
