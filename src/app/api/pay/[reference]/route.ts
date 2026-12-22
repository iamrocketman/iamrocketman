import { Errors } from "@/server/errors";
import { body, optStr, route, str, later } from "@/server/route";
import { audit, clientIp, enforce } from "@/server/security";
import { phone } from "@/server/validate";
import { optionalGuest } from "@/server/guest";
import { findPayable, payInfo } from "@/server/pay";
import { submitPayment } from "@/server/booking/flow";
import { paymentSubmitted } from "@/server/notify/templates";
import { scheduleTick } from "@/server/reminders";
import { verifyBySms } from "@/server/wallet-sms";

/** What to pay, where, and by when. The link secret comes in the X-Pay-Token header. */
export const GET = route<{ reference: string }>(async (req, { reference }) => {
  const ip = clientIp(req.headers);
  if (ip) await enforce(`pay:view:ip:${ip}`, 60, 600, "Too many requests. Please wait a few minutes.");
  const id = await findPayable(reference, req.headers.get("x-pay-token"), await optionalGuest(req));
  scheduleTick();
  return payInfo(id);
});

/** Report a bKash/Nagad/Upay payment. The booking moves to PAYMENT_SUBMITTED for the host to verify,
 * or straight to CONFIRMED when the wallet's SMS has already arrived and matches. */
export const POST = route<{ reference: string }>(async (req, { reference }) => {
  const b = await body(req);
  const t = optStr(b, "t");
  const rawMethod = str(b, "method");
  const rawSender = str(b, "senderNumber");
  const rawTrx = str(b, "trxId");
  const ip = clientIp(req.headers);
  if (ip) await enforce(`pay:submit:ip:${ip}`, 10, 3600, "Too many attempts. Please wait and try again, or contact us.");
  const id = await findPayable(reference, t, await optionalGuest(req));
  await enforce(`pay:submit:booking:${id}`, 6, 3600, "Too many attempts for this booking. Please contact us.");
  const e = new Errors();
  const method = rawMethod.trim().toUpperCase();
  if (method !== "BKASH" && method !== "NAGAD" && method !== "UPAY") e.add("method", "Choose bKash, Nagad or Upay");
  const sender = phone(e, "senderNumber", rawSender);
  const trx = rawTrx.replace(/\s+/g, "").toUpperCase();
  if (trx.length < 6 || trx.length > 20 || !/^[A-Z0-9]+$/.test(trx)) e.add("trxId", "Enter the transaction ID from your confirmation SMS (letters and numbers)");
  e.finish();
  const bk = await submitPayment(id, { method, senderNumber: sender, trxId: trx });
  await audit(null, "payment.submitted", "Booking", id, { reference: bk.reference, status: bk.status, method, amount: bk.deposit_amount }, ip);
  if (!(await verifyBySms(trx))) later(() => paymentSubmitted(bk, method, sender, trx));
  return payInfo(id);
});
