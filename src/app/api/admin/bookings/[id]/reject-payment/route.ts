import { body, later, route, uuid } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { flags } from "@/server/admin/bookings";
import * as flow from "@/server/booking/flow";
import { actionReason, logAction, withLink } from "@/server/admin/queues";
import { paymentRejected } from "@/server/notify/templates";

export const POST = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  const id = uuid(p.id);
  const b = ((await body(req)) ?? {}) as { reason?: unknown; notify?: boolean };
  const r = await flow.rejectPayment(id);
  await logAction(u, "payment.rejected", r.booking, { reason: actionReason(b) });
  if (flags(b).notify) later(() => paymentRejected(r.booking, r.payToken));
  return withLink(r.booking, r.payToken);
});
