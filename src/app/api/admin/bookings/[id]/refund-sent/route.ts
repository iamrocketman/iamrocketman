import { ApiError, Errors } from "@/server/errors";
import { body, later, route, uuid } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { flags } from "@/server/admin/bookings";
import { refundSent } from "@/server/booking/changes";
import { bookingDto } from "@/server/booking/model";
import { logAction } from "@/server/admin/queues";
import { refundSentEmail } from "@/server/notify/templates";
import * as v from "@/server/validate";

const METHODS = ["BKASH", "NAGAD", "UPAY", "CASH", "BANK_TRANSFER", "OTHER"];

/** The host has sent the refund: record it and tell the guest. */
export const POST = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  const id = uuid(p.id);
  const b = ((await body(req)) ?? {}) as { notify?: boolean; method?: unknown; note?: unknown };
  if (typeof b.method !== "string" || (b.note !== undefined && b.note !== null && typeof b.note !== "string"))
    throw ApiError.badRequest("Invalid request body: `method` and `note` must be text");
  const e = new Errors();
  const method = b.method.trim().toUpperCase();
  if (!METHODS.includes(method)) e.add("method", "Choose how the refund was sent");
  const note = typeof b.note === "string" ? v.text(e, "note", b.note, 0, 300) || null : null;
  e.finish();
  const bk = await refundSent(id, u.id, method, note);
  await logAction(u, "booking.refund_sent", bk, { amount: bk.refund_due, method });
  if (flags(b).notify) later(() => refundSentEmail(bk, bk.refund_due, method));
  return bookingDto(bk);
});
