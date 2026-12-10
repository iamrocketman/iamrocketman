import { body, later, route, uuid } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { audit } from "@/server/security";
import { cancel } from "@/server/booking/flow";
import { bookingDto } from "@/server/booking/model";
import { flags } from "@/server/admin/bookings";
import { clean } from "@/server/validate";
import { ApiError } from "@/server/errors";
import { bookingCancelled } from "@/server/notify/templates";

export const POST = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  const id = uuid(p.id);
  const f = flags(await body(req));
  if (f.reason !== undefined && f.reason !== null && typeof f.reason !== "string") throw ApiError.badRequest("Invalid request body: invalid field `reason`");
  const reason = typeof f.reason === "string" ? [...clean(f.reason)].slice(0, 500).join("") : null;
  const b = await cancel(id, reason);
  await audit(u.id, "booking.cancelled", "Booking", id, { reason: b.cancel_reason }, null);
  if (f.notify) later(() => bookingCancelled(b));
  return bookingDto(b);
});
