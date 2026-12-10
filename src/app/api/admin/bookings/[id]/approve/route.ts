import { queryOne } from "@/server/db";
import { ApiError } from "@/server/errors";
import { body, later, route, uuid } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { flags } from "@/server/admin/bookings";
import { audit } from "@/server/security";
import * as flow from "@/server/booking/flow";
import { refreshStale } from "@/server/calendar/sync";
import { logAction, withLink } from "@/server/admin/queues";
import { paymentRequested } from "@/server/notify/templates";

export const POST = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  const id = uuid(p.id);
  const b = (await body(req)) as { notify?: boolean };
  const s = (await queryOne<{ bkash_number: string; nagad_number: string; upay_number: string }>("SELECT bkash_number, nagad_number, upay_number FROM site_settings WHERE id = 1"))!;
  if (!s.bkash_number.trim() && !s.nagad_number.trim() && !s.upay_number.trim())
    throw new ApiError(422, "PAYMENT_NUMBERS_MISSING", "Add your bKash, Nagad or Upay number in Settings first, so the guest knows where to pay.");
  // Fresh Airbnb availability check, outside the lock (network call).
  const pid = await queryOne<{ property_id: string }>("SELECT property_id FROM bookings WHERE id = $1", [id]);
  if (pid) await refreshStale(pid.property_id, 60, 8000);
  let r: flow.Approved;
  try {
    r = await flow.approve(id);
  } catch (e) {
    if (e instanceof ApiError && e.code === "DATES_UNAVAILABLE") await audit(u.id, "booking.approve_blocked_by_clash", "Booking", id, null, null);
    throw e;
  }
  await logAction(u, "booking.approved", r.booking, { paymentExpiresAt: r.booking.payment_expires_at });
  if (flags(b).notify) later(() => paymentRequested(r.booking, r.payToken));
  return withLink(r.booking, r.payToken);
});
