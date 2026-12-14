import { body, later, route, uuid } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { flags } from "@/server/admin/bookings";
import { changeDto, rejectChange } from "@/server/booking/changes";
import { bookingDto } from "@/server/booking/model";
import { logAction } from "@/server/admin/queues";
import { changeRejected } from "@/server/notify/templates";

/** Turn down an open date change (money not received, or the dates are gone). The booking keeps its dates. */
export const POST = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  const id = uuid(p.id);
  const b = ((await body(req)) ?? {}) as { notify?: boolean };
  const r = await rejectChange(id, u.id);
  await logAction(u, "booking.date_change_rejected", r.booking, { to: [r.change.new_check_in, r.change.new_check_out] });
  if (flags(b).notify) later(() => changeRejected(r.booking, changeDto(r.change)));
  return bookingDto(r.booking);
});
