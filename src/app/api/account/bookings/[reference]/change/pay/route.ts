import { Errors } from "@/server/errors";
import { body, route, later, str } from "@/server/route";
import { audit, clientIp, enforce } from "@/server/security";
import { requireGuest } from "@/server/guest";
import { findDetail, ownedBookingId } from "@/server/account";
import { changeDto, submitChangePayment } from "@/server/booking/changes";
import { phone } from "@/server/validate";
import { changePaymentSubmitted } from "@/server/notify/templates";
import { verifyBySms } from "@/server/wallet-sms";

/** The guest reports paying the difference for new dates (bKash/Nagad/Upay); the wallet's SMS or the host confirms it. */
export const POST = route<{ reference: string }>(async (req, { reference }) => {
  const g = await requireGuest(req);
  const id = await ownedBookingId(g, reference);
  await enforce(`guest:change:pay:${g.id}`, 10, 3600, "Too many attempts. Please wait and try again, or contact us.");
  const b = await body(req);
  const e = new Errors();
  const method = str(b, "method").trim().toUpperCase();
  if (method !== "BKASH" && method !== "NAGAD" && method !== "UPAY") e.add("method", "Choose bKash, Nagad or Upay");
  const sender = phone(e, "senderNumber", str(b, "senderNumber"));
  const trx = str(b, "trxId").replace(/\s+/g, "").toUpperCase();
  if (trx.length < 6 || trx.length > 20 || !/^[A-Z0-9]+$/.test(trx)) e.add("trxId", "Enter the transaction ID from your confirmation SMS (letters and numbers)");
  e.finish();
  const r = await submitChangePayment(id, { method, senderNumber: sender, trxId: trx });
  await audit(null, "booking.date_change_paid", "Booking", id, { reference: r.booking.reference, method, amount: r.change.difference }, clientIp(req.headers));
  if (!(await verifyBySms(trx))) later(() => changePaymentSubmitted(r.booking, changeDto(r.change)));
  return findDetail(g, reference);
});
