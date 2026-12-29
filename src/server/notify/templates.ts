import "server-only";
import { queryOne } from "../db";
import { config } from "../env";
import { tokenHash } from "../auth";
import type { BookingRow } from "../booking/model";
import { branded, type Values } from "./branded";
import { bdt, dhakaTime, longDate, shortDate } from "./format";
import { deliver, enqueueEmail, notifyHosts } from "./outbox";
import { deliverEmail } from "./mailer";
import { ARRIVAL_COLS, arrivalReady, NO_ARRIVAL } from "../properties";

// Booking and account emails: which branded template (emails/templates.mjs) goes to whom, with which
// values. Request, payment and account emails greet "Dear guest"; stay emails use the first name.

const site = () => config.siteUrl;

type Contact = { phone: string; whatsapp: string; email: string; notification_email: string };
async function contact(): Promise<Contact> {
  return (
    (await queryOne<Contact>("SELECT phone, whatsapp, email, notification_email FROM site_settings WHERE id = 1").catch(() => null)) ?? {
      phone: "", whatsapp: "", email: "", notification_email: "",
    }
  );
}

/** Host notification addresses: Admin -> Settings plus ADMIN_NOTIFY_EMAILS, no duplicates. */
export async function adminRecipients(): Promise<string[]> {
  const c = await contact();
  const out: string[] = [];
  for (const raw of [c.notification_email, ...(process.env.ADMIN_NOTIFY_EMAILS ?? "").split(","), process.env.ADMIN_NOTIFICATION_EMAIL ?? ""]) {
    const e = raw.trim().toLowerCase();
    if (e.includes("@") && !out.includes(e)) out.push(e);
  }
  return out;
}

type PaySettings = { bkash_number: string; nagad_number: string; upay_number: string; payment_instructions: string };
async function paySettings(): Promise<PaySettings> {
  return (
    (await queryOne<PaySettings>("SELECT bkash_number, nagad_number, upay_number, payment_instructions FROM site_settings WHERE id = 1").catch(() => null)) ?? {
      bkash_number: "", nagad_number: "", upay_number: "", payment_instructions: "",
    }
  );
}

type PropInfo = { name: string; check_in_time: string; check_out_time: string };
async function propInfo(b: BookingRow): Promise<PropInfo | null> {
  return queryOne<PropInfo>("SELECT name, check_in_time, check_out_time FROM properties WHERE id = $1", [b.property_id]).catch(() => null);
}

const nightsAndGuests = (b: BookingRow) => `${b.nights} night${b.nights > 1 ? "s" : ""}, ${b.guests} guest${b.guests > 1 ? "s" : ""}`;

/** The values nearly every booking email shows. */
function stay(b: BookingRow, p: PropInfo) {
  return {
    REFERENCE: b.reference, PROPERTY_NAME: p.name, STAY: nightsAndGuests(b), TOTAL: bdt(b.total_amount),
    CHECK_IN: `${longDate(b.check_in)}, from ${p.check_in_time}`, CHECK_OUT: `${longDate(b.check_out)}, by ${p.check_out_time}`,
    PAY_AT_CHECK_IN: b.balance_amount > 0 ? `${bdt(b.balance_amount)} (cash, bKash, Nagad or Upay)` : "Nothing",
  };
}
/** The same for a host notice, one per line. */
const stayLines = (b: BookingRow, p: PropInfo) => [
  `Booking number: ${b.reference}`, `Apartment: ${p.name}`, `Check-in: ${longDate(b.check_in)}, from ${p.check_in_time}`,
  `Check-out: ${longDate(b.check_out)}, by ${p.check_out_time}`, `Stay: ${nightsAndGuests(b)}`, `Total: ${bdt(b.total_amount)}`,
];
const amountDue = (b: BookingRow) => `${bdt(b.deposit_amount)}${b.balance_amount > 0 ? " (20% deposit)" : ""}`;

const firstName = (full: string) => full.trim().split(/\s+/)[0] || "Guest";
const shortHash = (token: string) => tokenHash(token).slice(0, 16);
export const payLink = (b: BookingRow, token: string) => `${site()}/pay/${b.reference}?t=${token}`;

/** Queue one email made from a template and send it. */
async function queue(key: string, kind: string, to: string, template: string, values: Values, replyTo: string | null, bookingId: string | null) {
  try {
    const id = await enqueueEmail({ key, kind, to, ...branded(template, values), replyTo, bookingId, isAlert: false });
    if (id) await deliver(id);
  } catch (e) {
    console.error("could not queue email:", kind, e instanceof Error ? e.message : "");
  }
}

async function pushHosts(key: string, kind: string, title: string, body: string, url: string, bookingId: string) {
  await notifyHosts({ key, kind, title, body, url, bookingId, isAlert: false }, null);
}

export async function bookingRequested(b: BookingRow) {
  const p = await propInfo(b);
  if (!p) return;
  await pushHosts(
    `push_requested:${b.id}`, "new_request", "New booking request",
    `${b.reference}: ${firstName(b.guest_name)}, ${p.name}, ${shortDate(b.check_in)} to ${shortDate(b.check_out)}, ${b.guests} guest${b.guests > 1 ? "s" : ""}`,
    "/admin", b.id,
  );
  await queue(
    `requested:${b.id}`, "booking_requested", b.guest_email, "lakeview-booking-request-received",
    { ...stay(b, p), AMOUNT_DUE: amountDue(b), BOOKING_LINK: statusLink(b) }, (await contact()).email, b.id,
  );
  const details = [...stayLines(b, p), "", `Guest: ${b.guest_name}`, `Email: ${b.guest_email}`, `Phone: ${b.guest_phone}`, `Message: ${b.guest_message ?? "none"}`];
  for (const adminTo of await adminRecipients()) {
    await queue(
      `requested_host:${b.id}:${adminTo}`, "booking_requested_host", adminTo, "lakeview-host-notice",
      { SUBJECT: `New booking request ${b.reference} – ${p.name}`, TITLE: "A new booking request is waiting", DETAILS: details.join("\n"), ACTION_LINK: `${site()}/admin/bookings/${b.id}` },
      b.guest_email, b.id,
    );
  }
}

const walletName = (method: string) => (method === "NAGAD" ? "Nagad" : method === "UPAY" ? "Upay" : "bKash");

/** Where to send the money: the wallets the host has set a number for, then the host's own instructions. */
function payTo(to: PaySettings): string {
  const set = [to.bkash_number && `bKash ${to.bkash_number}`, to.nagad_number && `Nagad ${to.nagad_number}`, to.upay_number && `Upay ${to.upay_number}`].filter(Boolean) as string[];
  const where = !set.length ? "the bKash, Nagad or Upay number on the payment page"
    : `${set.length > 1 ? `${set.slice(0, -1).join(", ")} or ${set.at(-1)}` : set[0]} (use Send Money)`;
  const extra = to.payment_instructions.trim().replace(/\.$/, "");
  return extra ? `${where}. ${extra}` : where;
}

/** Approved: ask the guest to pay the deposit (or the full amount for short stays). */
export async function paymentRequested(b: BookingRow, token: string) {
  const p = await propInfo(b);
  if (!p) return;
  await queue(
    `pay_requested:${b.id}:${shortHash(token)}`, "payment_requested", b.guest_email, "lakeview-payment-needed",
    {
      ...stay(b, p), TOTAL: `${bdt(b.total_amount)}${b.balance_amount > 0 ? " (you pay a 20% deposit now)" : ""}`,
      AMOUNT_DUE: bdt(b.deposit_amount), PAY_BEFORE: payBefore(b), PAY_LINK: payLink(b, token), PAY_TO: payTo(await paySettings()),
    },
    (await contact()).email, b.id,
  );
}
const payBefore = (b: BookingRow) => (b.payment_expires_at ? dhakaTime(b.payment_expires_at) : "the deadline on the payment page");

export async function bookingRejected(b: BookingRow) {
  const p = await propInfo(b);
  if (!p) return;
  await queue(
    `rejected:${b.id}`, "booking_rejected", b.guest_email, "lakeview-request-not-accepted",
    { ...stay(b, p), NOTE: b.cancel_reason ? `Note from the host: ${b.cancel_reason}` : null }, (await contact()).email, b.id,
  );
}

/** A guest reported a payment: ask the hosts to check it. */
export async function paymentSubmitted(b: BookingRow, method: string, sender: string, trxId: string) {
  const p = await propInfo(b);
  if (!p) return;
  await pushHosts(
    `push_pay_submitted:${b.id}:${trxId}`, "payment_submitted", "Payment to verify",
    `${b.reference}: ${firstName(b.guest_name)} sent ${bdt(b.deposit_amount)} by ${walletName(method)}. Check it arrived.`,
    "/admin/payments", b.id,
  );
  const details = [
    "Check that this payment has arrived in your account, then verify it. The booking is confirmed only after that.", "",
    `Expected amount: ${bdt(b.deposit_amount)}`, `Method: ${walletName(method)}`, `Sender number: ${sender}`, `TrxID: ${trxId}`, `Guest: ${b.guest_name}`, "",
    ...stayLines(b, p),
  ];
  for (const to of await adminRecipients()) {
    await queue(
      `pay_submitted:${b.id}:${trxId}:${to}`, "payment_submitted", to, "lakeview-host-notice",
      { SUBJECT: `Payment to verify ${b.reference} – ${p.name}`, TITLE: "A payment is waiting for your check", DETAILS: details.join("\n"), ACTION_LINK: `${site()}/admin/payments` },
      b.guest_email, b.id,
    );
  }
  // The guest's receipt: what they reported, and what happens next.
  await queue(
    `pay_received_guest:${b.id}:${trxId}`, "payment_received", b.guest_email, "lakeview-payment-details-received",
    { ...stay(b, p), AMOUNT_PAID: bdt(b.deposit_amount), METHOD: walletName(method), SENDER_NUMBER: sender, TRX_ID: trxId },
    (await contact()).email, b.id,
  );
}

/** The host could not find the payment: ask the guest to check and resubmit. */
export async function paymentRejected(b: BookingRow, token: string) {
  const p = await propInfo(b);
  if (!p) return;
  await queue(
    `pay_rejected:${b.id}:${shortHash(token)}`, "payment_rejected", b.guest_email, "lakeview-payment-not-verified",
    { ...stay(b, p), AMOUNT_DUE: bdt(b.deposit_amount), PAY_BEFORE: payBefore(b), PAY_LINK: payLink(b, token) }, (await contact()).email, b.id,
  );
}

/** The guest didn't pay in time: the dates were released. */
export async function bookingExpired(b: BookingRow) {
  const p = await propInfo(b);
  if (!p) return;
  await queue(`released:${b.id}`, "booking_released", b.guest_email, "lakeview-booking-released", stay(b, p), (await contact()).email, b.id);
}

/** Nobody answered the request within 24 hours. */
export async function requestExpired(b: BookingRow) {
  const p = await propInfo(b);
  if (!p) return;
  await queue(`request_expired:${b.id}`, "request_expired", b.guest_email, "lakeview-request-expired", stay(b, p), (await contact()).email, b.id);
}

/** The payment deadline is close (the link itself is only in the first email). */
export async function paymentReminder(b: BookingRow) {
  const p = await propInfo(b);
  if (!p || !b.payment_expires_at) return;
  await queue(
    `pay_reminder:${b.id}:${Math.floor(b.payment_expires_at.getTime() / 1000)}`, "payment_reminder", b.guest_email, "lakeview-payment-reminder",
    { ...stay(b, p), AMOUNT_DUE: bdt(b.deposit_amount), PAY_BEFORE: payBefore(b) }, (await contact()).email, b.id,
  );
}

export const statusLink = (b: BookingRow) => `${site()}/booking/status?ref=${encodeURIComponent(b.reference)}`;

/** Payment verified (or confirmed by the host): the guest's confirmation, with the booking number up front. */
export async function bookingConfirmed(b: BookingRow) {
  const p = await arrivalInfo(b);
  if (!p) return;
  // Money the host has verified; a booking confirmed by hand may have none yet.
  const paid = Number((await queryOne<{ s: number }>(
    "SELECT COALESCE(sum(amount), 0)::bigint AS s FROM payments WHERE booking_id = $1 AND review = 'VERIFIED'", [b.id]).catch(() => null))?.s ?? 0);
  const due = Math.max(0, b.total_amount - paid);
  const coupon = b.discount_amount > 0 && b.coupon_code ? ` (coupon ${b.coupon_code}: ${bdt(b.discount_amount)} already taken off)` : "";
  await queue(
    `confirmed:${b.id}`, "booking_confirmed", b.guest_email, "lakeview-booking-confirmed",
    {
      ...stay(b, p), BOOKING_LINK: statusLink(b), HOUSE_RULES: houseRules(p),
      // The guest has paid (or the host confirmed by hand), so the exact address can go in this email.
      ADDRESS: fullAddress(p) || "We will send the exact address on WhatsApp before your stay.", MAP_LINK: mapLink(p),
      TOTAL: `${bdt(b.total_amount)}${coupon}`, AMOUNT_PAID: paid > 0 ? bdt(paid) : "Nothing yet",
      PAY_AT_CHECK_IN: due > 0 ? `${bdt(due)} (cash, bKash, Nagad or Upay)` : "Nothing, you are all paid",
    },
    (await contact()).email, b.id,
  );
}

export async function bookingCancelled(b: BookingRow) {
  const p = await propInfo(b);
  if (!p) return;
  await queue(
    `cancelled:${b.id}:${b.cancelled_at ? Math.floor(b.cancelled_at.getTime() / 1000) : 0}`, "booking_cancelled", b.guest_email, "lakeview-booking-cancelled",
    { ...stay(b, p), NOTE: b.cancel_reason ? `Reason: ${b.cancel_reason}` : null }, (await contact()).email, b.id,
  );
}

/** A guest withdrew their own pending request: tell the guest and the host. */
export async function bookingWithdrawn(b: BookingRow) {
  const p = await propInfo(b);
  if (!p) return;
  await queue(`withdrawn:${b.id}`, "booking_withdrawn", b.guest_email, "lakeview-request-withdrawn", stay(b, p), (await contact()).email, b.id);
  const details = ["The guest withdrew this request from their account. The dates are free again. No action is needed.", "", ...stayLines(b, p), "", `Guest: ${b.guest_name}`, `Email: ${b.guest_email}`];
  for (const adminTo of await adminRecipients()) {
    await queue(
      `withdrawn_host:${b.id}:${adminTo}`, "booking_withdrawn_host", adminTo, "lakeview-host-notice",
      { SUBJECT: `Request withdrawn ${b.reference} – ${p.name}`, TITLE: "A guest withdrew their request", DETAILS: details.join("\n"), ACTION_LINK: `${site()}/admin/bookings/${b.id}` },
      b.guest_email, b.id,
    );
  }
}

// Account emails go out directly (no outbox): they carry short-lived secrets and can be re-requested.
// They never use the name typed at sign-up: anyone can type anything there, with someone else's address.
async function sendDirect(to: string, template: string, values: Values = {}) {
  const m = branded(template, values);
  const o = await deliverEmail(to, m.subject, m.html, m.text, (await contact()).email || null);
  if (o.kind === "failed") console.error("email send failed:", m.subject, o.why);
}

export async function guestVerifyEmail(to: string, name: string, token: string) {
  await sendDirect(to, "lakeview-confirm-email", { ACTION_LINK: `${site()}/account/verify?token=${token}` });
}

export async function guestResetEmail(to: string, name: string, token: string) {
  await sendDirect(to, "lakeview-reset-password", { ACTION_LINK: `${site()}/account/reset?token=${token}` });
}

export async function guestAlreadyRegistered(to: string) {
  await sendDirect(to, "lakeview-already-registered");
}

/** A sign-up with a phone number that already has an account, under another email. */
export async function guestPhoneInUse(to: string) {
  await sendDirect(to, "lakeview-general-message", {
    SUBJECT: "Your phone number already has an account", TITLE: "This phone number already has an account",
    MESSAGE: "You tried to create a Lakeview Stay account, but the phone number you entered already belongs to an account with a different email. " +
      "Each phone number can have one account, so please sign in with the email you used before.\n\nNot your account, or can't remember the email? Call or WhatsApp us and we will help.",
    BUTTON_LABEL: "Sign in", BUTTON_LINK: `${site()}/account/login`,
  });
}

/** After a guest confirms their email address: a short welcome from hello@. */
export async function guestWelcome(to: string) {
  await sendDirect(to, "lakeview-welcome");
}

export const reviewLink = (b: BookingRow, token: string) => `${site()}/review/${b.reference}?t=${token}`;

/** Two hours after checkout: ask the guest how the stay was. The link belongs to this booking, so the review is filed under this apartment. */
export async function reviewRequested(b: BookingRow, token: string) {
  const p = await propInfo(b);
  if (!p) return;
  await queue(
    `review_request:${b.id}`, "review_request", b.guest_email, "lakeview-review-request",
    { ...stay(b, p), GUEST_NAME: firstName(b.guest_name), REVIEW_LINK: reviewLink(b, token) }, (await contact()).email, b.id,
  );
}

/** A guest sent a review: tell the hosts it is waiting to be published. */
export async function reviewSubmitted(bookingId: string, reference: string, propertyName: string, guestName: string, rating: number) {
  const title = "New guest review";
  const body = `${reference}: ${guestName} gave ${propertyName} ${rating} star${rating > 1 ? "s" : ""}. It stays hidden until you publish it in Reviews.`;
  await notifyHosts(
    { key: `review_submitted:${bookingId}`, kind: "review_submitted", title, body, url: "/admin/reviews", bookingId, isAlert: false },
    branded("lakeview-host-notice", { SUBJECT: `New review from ${guestName} – ${propertyName}`, TITLE: title, DETAILS: body, ACTION_LINK: `${site()}/admin/reviews` }),
  );
}

type Arrival = PropInfo & {
  slug: string; address_line: string; area: string; city: string; latitude: number | null; longitude: number | null; house_rules: string[];
  unit_details: string; access_instructions: string; wifi_name: string; wifi_password: string; maps_url: string;
};
async function arrivalInfo(b: BookingRow): Promise<Arrival | null> {
  const extra = (await arrivalReady().catch(() => false)) ? `, ${ARRIVAL_COLS}` : "";
  const p = await queryOne<Arrival>(
    `SELECT name, slug, check_in_time, check_out_time, address_line, area, city, latitude, longitude, house_rules${extra} FROM properties WHERE id = $1`,
    [b.property_id]).catch(() => null);
  return p && { ...NO_ARRIVAL, ...p };
}
const fullAddress = (p: Arrival) => [p.address_line, p.area, p.city].filter((x) => x && x.trim()).join(", ");
const mapLink = (p: Arrival) =>
  p.maps_url ||
  (p.latitude !== null && p.longitude !== null
    ? `https://www.google.com/maps/search/?api=1&query=${p.latitude},${p.longitude}`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fullAddress(p) || p.name)}`);

const houseRules = (p: Arrival) => p.house_rules.filter((x) => x.trim()).slice(0, 8).join("\n");

/** 12 hours before check-in (or straight away if confirmed later): address, how to get in, Wi-Fi and the map link. */
export async function checkInDetails(b: BookingRow) {
  const p = await arrivalInfo(b);
  if (!p) return;
  await queue(
    `checkin:${b.id}:${b.check_in}`, "check_in", b.guest_email, "lakeview-check-in-details",
    {
      ...stay(b, p), GUEST_NAME: firstName(b.guest_name), ADDRESS: fullAddress(p) || "We will send it on WhatsApp", MAP_LINK: mapLink(p), HOUSE_RULES: houseRules(p),
      FLAT: p.unit_details, GETTING_IN: p.access_instructions, WIFI_NAME: p.wifi_name, WIFI_PASSWORD: p.wifi_password,
    },
    (await contact()).email, b.id,
  );
}

/** 12 hours before check-out: the time, what to do before leaving, and how to ask for a later check-out. */
export async function checkOutReminder(b: BookingRow) {
  const p = await propInfo(b);
  if (!p) return;
  await queue(
    `checkout:${b.id}:${b.check_out}`, "check_out", b.guest_email, "lakeview-check-out-reminder",
    { ...stay(b, p), GUEST_NAME: firstName(b.guest_name) }, (await contact()).email, b.id,
  );
}

// ---------------------------------------------------------------- guest cancellations, date changes, refunds

const accountLink = (b: BookingRow) => `${site()}/account/bookings/${b.reference}`;

async function hostNotice(key: string, kind: string, b: BookingRow, title: string, body: string, isAlert = false) {
  await notifyHosts(
    { key, kind, title, body, url: `/admin/bookings/${b.id}`, bookingId: b.id, isAlert },
    branded("lakeview-host-notice", {
      SUBJECT: title.includes(b.reference) ? title : `${title} – ${b.reference}`, TITLE: title, DETAILS: body, ACTION_LINK: `${site()}/admin/bookings/${b.id}`,
    }),
  );
}

/** A guest cancelled a paid or confirmed booking from their account. */
export async function guestCancelled(b: BookingRow, refund: number, percent: number) {
  const p = await propInfo(b);
  if (!p) return;
  await queue(
    `guest_cancelled:${b.id}`, "guest_cancelled", b.guest_email, "lakeview-guest-cancellation",
    {
      ...stay(b, p), GUEST_NAME: firstName(b.guest_name), BOOKING_LINK: accountLink(b),
      REFUND: refund > 0 ? `${bdt(refund)} (${percent}% under our cancellation policy)` : "None, there was no payment to refund",
    },
    (await contact()).email, b.id,
  );
  await hostNotice(`guest_cancelled_host:${b.id}`, "guest_cancelled_host", b, `Guest cancelled ${b.reference}`,
    `${b.guest_name} cancelled ${p.name}, ${shortDate(b.check_in)} to ${shortDate(b.check_out)}. The dates are free again. ` +
    (refund > 0 ? `Refund due: ${bdt(refund)} (${percent}%). Send it and press "Refund sent" on the booking.` : "No refund is due."), refund > 0);
}

type ChangeInfo = { id: string; checkIn: string; checkOut: string; oldCheckIn: string; oldCheckOut: string; difference: number; expiresAt: Date | null };
type PlanInfo = { newTotal: number; refund: number; payNow: number; nights: number };

const period = (from: string, to: string) => `${longDate(from)} to ${longDate(to)}`;

/** The guest's new dates are in place (cheaper or same price at once, or after the host verified the difference). */
export async function dateChanged(b: BookingRow, ch: ChangeInfo, x: PlanInfo) {
  const p = await propInfo(b);
  if (!p) return;
  await queue(
    `date_changed:${ch.id}`, "date_changed", b.guest_email, "lakeview-new-dates-confirmed",
    {
      ...stay(b, p), GUEST_NAME: firstName(b.guest_name), BOOKING_LINK: accountLink(b), TOTAL: bdt(x.newTotal), OLD_DATES: period(ch.oldCheckIn, ch.oldCheckOut),
      NEW_CHECK_IN: `${longDate(ch.checkIn)}, from ${p.check_in_time}`, NEW_CHECK_OUT: `${longDate(ch.checkOut)}, by ${p.check_out_time}`,
      PRICE_CHANGE: x.refund > 0
        ? `The new stay costs less, so we will refund ${bdt(x.refund)} to the number you paid from and email you when it is sent.`
        : ch.difference > 0 ? `Thank you, we received the ${bdt(ch.difference)} difference.` : null,
    },
    (await contact()).email, b.id,
  );
  await hostNotice(`date_changed_host:${ch.id}`, "date_changed_host", b, `${b.reference} moved to new dates`,
    `${b.guest_name} moved ${p.name} from ${shortDate(ch.oldCheckIn)}–${shortDate(ch.oldCheckOut)} to ${shortDate(ch.checkIn)}–${shortDate(ch.checkOut)}. ` +
    (x.refund > 0 ? `Refund due: ${bdt(x.refund)}.` : ch.difference > 0 ? `Difference ${bdt(ch.difference)} received.` : "Same price."), x.refund > 0);
}

/** New dates cost more: they are held while the guest pays the difference. */
export async function changeAwaitingPayment(b: BookingRow, ch: ChangeInfo) {
  const p = await propInfo(b);
  if (!p) return;
  await queue(
    `change_pay:${ch.id}`, "change_awaiting_payment", b.guest_email, "lakeview-new-dates-held",
    {
      ...stay(b, p), GUEST_NAME: firstName(b.guest_name), DIFFERENCE: bdt(ch.difference), PAY_LINK: accountLink(b),
      PAY_BEFORE: ch.expiresAt ? dhakaTime(ch.expiresAt) : "the deadline on your booking page",
      REQUESTED_DATES: period(ch.checkIn, ch.checkOut), CURRENT_DATES: period(ch.oldCheckIn, ch.oldCheckOut),
    },
    (await contact()).email, b.id,
  );
}

/** The guest reported paying the difference: the host checks the money arrived. */
export async function changePaymentSubmitted(b: BookingRow, ch: ChangeInfo & { method: string | null; trxId: string | null; senderNumber: string | null }) {
  await hostNotice(`change_paid:${ch.id}`, "change_payment_submitted", b, `Check payment for date change ${b.reference}`,
    `${b.guest_name} sent ${bdt(ch.difference)} by ${ch.method ?? "?"} from ${ch.senderNumber ?? "?"} (TrxID ${ch.trxId ?? "?"}) to move to ${shortDate(ch.checkIn)}–${shortDate(ch.checkOut)}. ` +
    "Check it arrived, then press Approve change on the booking.");
}

/** The wallet's SMS matched the guest's payment, so the booking was confirmed without the host. */
export async function paidBySms(b: BookingRow) {
  await hostNotice(`paid_by_sms:${b.id}`, "payment_verified", b, "Payment received, booking confirmed",
    `${b.reference}: ${firstName(b.guest_name)} paid ${bdt(b.deposit_amount)}. It matched the SMS from your phone, so there is nothing to do.`);
}

/** The host turned the change down (payment not received, or dates gone): old dates kept. */
export async function changeRejected(b: BookingRow, ch: ChangeInfo) {
  const p = await propInfo(b);
  if (!p) return;
  await queue(
    `change_rejected:${ch.id}`, "change_rejected", b.guest_email, "lakeview-date-change-not-made",
    { ...stay(b, p), GUEST_NAME: firstName(b.guest_name), BOOKING_LINK: accountLink(b), REQUESTED_DATES: period(ch.checkIn, ch.checkOut), CURRENT_DATES: period(b.check_in, b.check_out) },
    (await contact()).email, b.id,
  );
}

/** The host sent the refund. */
export async function refundSentEmail(b: BookingRow, amount: number, method: string) {
  const p = await propInfo(b);
  if (!p) return;
  const how = ({ BKASH: "bKash", NAGAD: "Nagad", UPAY: "Upay", CASH: "cash", BANK_TRANSFER: "bank transfer" } as Record<string, string>)[method] ?? method;
  await queue(
    `refund_sent:${b.id}:${b.refund_sent_at ? Math.floor(b.refund_sent_at.getTime() / 1000) : 0}`, "refund_sent", b.guest_email, "lakeview-refund-sent",
    { ...stay(b, p), GUEST_NAME: firstName(b.guest_name), BOOKING_LINK: accountLink(b), REFUND_AMOUNT: bdt(amount), METHOD: how, NOTE: b.refund_note ? `Note: ${b.refund_note}` : null },
    (await contact()).email, b.id,
  );
}
