import { body, later, route, uuid } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { flags } from "@/server/admin/bookings";
import { approveChange, changeDto } from "@/server/booking/changes";
import { bookingDto } from "@/server/booking/model";
import { logAction } from "@/server/admin/queues";
import { dateChanged } from "@/server/notify/templates";

/** The difference for a date change arrived: move the booking to its new dates. */
export const POST = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  const id = uuid(p.id);
  const b = ((await body(req)) ?? {}) as { notify?: boolean };
  const r = await approveChange(id, u.id);
  await logAction(u, "booking.date_change_approved", r.booking, { to: [r.change.new_check_in, r.change.new_check_out], amount: r.change.difference });
  if (flags(b).notify) later(() => dateChanged(r.booking, changeDto(r.change), r.plan));
  return bookingDto(r.booking);
});
