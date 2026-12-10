import { body, later, route, uuid } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { flags } from "@/server/admin/bookings";
import * as flow from "@/server/booking/flow";
import { bookingDto } from "@/server/booking/model";
import { actionReason, logAction } from "@/server/admin/queues";
import { bookingRejected } from "@/server/notify/templates";

export const POST = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  const id = uuid(p.id);
  const b = ((await body(req)) ?? {}) as { reason?: unknown; notify?: boolean };
  const bk = await flow.reject(id, actionReason(b));
  await logAction(u, "booking.rejected", bk, { reason: bk.cancel_reason });
  if (flags(b).notify) later(() => bookingRejected(bk));
  return bookingDto(bk);
});
