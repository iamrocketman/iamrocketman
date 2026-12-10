import { route, uuid } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import * as flow from "@/server/booking/flow";
import { logAction, withLink } from "@/server/admin/queues";

export const POST = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  const r = await flow.newPayLink(uuid(p.id));
  await logAction(u, "booking.pay_link_renewed", r.booking, {});
  return withLink(r.booking, r.payToken);
});
