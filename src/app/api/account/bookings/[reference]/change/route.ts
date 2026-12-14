import { ApiError } from "@/server/errors";
import { body, route, later } from "@/server/route";
import { audit, clientIp, enforce } from "@/server/security";
import { requireGuest } from "@/server/guest";
import { findDetail, ownedBookingId } from "@/server/account";
import { changeDto, previewChange, requestChange } from "@/server/booking/changes";
import { parseDate } from "@/server/validate";
import { changeAwaitingPayment, dateChanged } from "@/server/notify/templates";

/**
 * Move a confirmed booking to other free dates. `preview: true` only prices them. Otherwise:
 * same price or cheaper is applied at once; dearer holds the new dates while the guest pays the difference.
 */
export const POST = route<{ reference: string }>(async (req, { reference }) => {
  const g = await requireGuest(req);
  const id = await ownedBookingId(g, reference);
  const b = await body<Record<string, unknown>>(req);
  const checkIn = parseDate(typeof b?.checkIn === "string" ? b.checkIn : null);
  const checkOut = parseDate(typeof b?.checkOut === "string" ? b.checkOut : null);
  if (!checkIn) throw new ApiError(422, "RULE_VIOLATION", "Choose a check-in date").withField("checkIn");
  if (!checkOut) throw new ApiError(422, "RULE_VIOLATION", "Choose a check-out date").withField("checkOut");
  if (b?.preview === true) {
    await enforce(`guest:change:preview:${g.id}`, 60, 600, "Too many checks. Please wait a few minutes.");
    return { plan: await previewChange(id, checkIn, checkOut) };
  }
  await enforce(`guest:change:${g.id}`, 10, 3600, "Too many date changes. Please wait and try again, or contact us.");
  const r = await requestChange(id, checkIn, checkOut);
  const ch = changeDto(r.change);
  await audit(null, "booking.date_change_requested", "Booking", id,
    { reference: r.booking.reference, from: [ch.oldCheckIn, ch.oldCheckOut], to: [ch.checkIn, ch.checkOut], difference: ch.difference, status: ch.status }, clientIp(req.headers));
  if (r.change.status === "APPLIED") later(() => dateChanged(r.booking, ch, r.plan));
  else later(() => changeAwaitingPayment(r.booking, ch));
  return findDetail(g, reference);
});
