import { body, later, route, uuid } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { flags } from "@/server/admin/bookings";
import * as flow from "@/server/booking/flow";
import { bookingDto } from "@/server/booking/model";
import { logAction } from "@/server/admin/queues";
import { bookingConfirmed } from "@/server/notify/templates";

export const POST = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  const id = uuid(p.id);
  const b = ((await body(req)) ?? {}) as { notify?: boolean };
  const bk = await flow.verifyPayment(id, u.id);
  await logAction(u, "payment.verified", bk, { amount: bk.deposit_amount });
  if (flags(b).notify) later(() => bookingConfirmed(bk));
  return bookingDto(bk);
});
