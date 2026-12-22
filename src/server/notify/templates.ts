import "server-only";
import { queryOne } from "../db";
import { config } from "../env";
import { tokenHash } from "../auth";
import type { BookingRow } from "../booking/model";
import { bdt, dhakaTime, esc, longDate, shortDate } from "./format";
import { deliver, enqueueEmail, notifyHosts } from "./outbox";
import { deliverEmail } from "./mailer";
import { whatsappLink } from "@/lib/whatsapp";
import { ARRIVAL_COLS, arrivalReady, NO_ARRIVAL } from "../properties";

// Booking and account emails. Wording kept identical. No emojis.

type Rows = [string, string][];
const site = () => config.siteUrl;

function layout(title: string, intro: string, rows: Rows, footer: string): [string, string] {
  const table = rows
    .map(([k, v]) => `<tr><td style="padding:6px 12px 6px 0;color:#777">${esc(k)}</td><td style="padding:6px 0;color:#202020;font-weight:600">${esc(v)}</td></tr>`)
    .join("");
  const html =
    `<div style="font-family:Montserrat,Arial,sans-serif;background:#F8F4EC;padding:24px"><div style="max-width:560px;margin:auto;background:#fff;border-radius:16px;padding:28px">` +
    `<div style="font-family:Montserrat,Arial,sans-serif;font-size:22px;font-weight:800;color:#202020">Lakeview <span style="color:#B51F26">Stay</span></div>` +
    `<h1 style="font-family:Montserrat,Arial,sans-serif;font-size:20px;color:#202020;margin:20px 0 8px">${esc(title)}</h1><p style="color:#444;line-height:1.6">${esc(intro)}</p>` +
    `<table style="font-size:14px;margin:16px 0">${table}</table><p style="color:#777;font-size:13px;line-height:1.6">${esc(footer)}</p></div></div>`;
  const text = `${title}\n\n${intro}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${footer}`;
  return [html, text];
}

function layoutRowsButton(title: string, intro: string, rows: Rows, button: string, link: string, footer: string): [string, string] {
  const [html, text] = layout(title, intro, rows, footer);
  const btn = `</table><p style="margin:20px 0"><a href="${esc(link)}" style="display:inline-block;background:#B51F26;color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px">${esc(button)}</a></p>`;
  const i = text.lastIndexOf("\n\n");
  return [html.replace("</table>", btn), i >= 0 ? `${text.slice(0, i)}\n\n${button}: ${link}${text.slice(i)}` : `${text}\n\n${button}: ${link}`];
}

function layoutWithButton(title: string, intro: string, button: string, link: string, footer: string): [string, string] {
  const html =
    `<div style="font-family:Montserrat,Arial,sans-serif;background:#F8F4EC;padding:24px"><div style="max-width:560px;margin:auto;background:#fff;border-radius:16px;padding:28px">` +
    `<div style="font-size:22px;font-weight:800;color:#202020">Lakeview <span style="color:#B51F26">Stay</span></div>` +
    `<h1 style="font-size:20px;color:#202020;margin:20px 0 8px">${esc(title)}</h1><p style="color:#444;line-height:1.6">${esc(intro)}</p>` +
    `<p style="margin:24px 0"><a href="${esc(link)}" style="background:#B51F26;color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px;display:inline-block">${esc(button)}</a></p>` +
    `<p style="color:#777;font-size:13px;line-height:1.6">Or paste this link into your browser:<br>${esc(link)}</p><p style="color:#777;font-size:13px;line-height:1.6">${esc(footer)}</p></div></div>`;
  return [html, `${title}\n\n${intro}\n\n${button}: ${link}\n\n${footer}`];
}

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

type PayTo = { bkash_number: string; nagad_number: string; upay_number: string; payment_instructions: string };
async function payTo(): Promise<PayTo> {
  return (
    (await queryOne<PayTo>("SELECT bkash_number, nagad_number, upay_number, payment_instructions FROM site_settings WHERE id = 1").catch(() => null)) ?? {
      bkash_number: "", nagad_number: "", upay_number: "", payment_instructions: "",
    }
  );
}

type PropInfo = { name: string; check_in_time: string; check_out_time: string };
async function propInfo(b: BookingRow): Promise<PropInfo | null> {
  return queryOne<PropInfo>("SELECT name, check_in_time, check_out_time FROM properties WHERE id = $1", [b.property_id]).catch(() => null);
}

function rows(b: BookingRow, p: PropInfo): Rows {
  return [
    ["Reference", b.reference],
    ["Property", p.name],
    ["Check-in", `${longDate(b.check_in)} from ${p.check_in_time}`],
    ["Check-out", `${longDate(b.check_out)} by ${p.check_out_time}`],
    ["Nights", String(b.nights)],
    ["Guests", String(b.guests)],
    ["Total", bdt(b.total_amount)],
  ];
}

const firstName = (full: string) => full.trim().split(/\s+/)[0] || "Guest";
const shortHash = (token: string) => tokenHash(token).slice(0, 16);
export const payLink = (b: BookingRow, token: string) => `${site()}/pay/${b.reference}?t=${token}`;

async function queue(key: string, kind: string, to: string, subject: string, [html, text]: [string, string], replyTo: string | null, bookingId: string | null) {
  try {
    const id = await enqueueEmail({ key, kind, to, subject, html, text, replyTo, bookingId, isAlert: false });
    if (id) await deliver(id);
  } catch (e) {
    console.error("could not queue email:", kind, e instanceof Error ? e.message : "");
  }
}

async function pushHosts(key: string, kind: string, title: string, body: string, url: string, bookingId: string) {
  await notifyHosts({ key, kind, title, body, url, bookingId, isAlert: false }, null);
}

const phoneSuffix = (c: Contact, fmt: (p: string) => string) => (c.phone ? fmt(c.phone) : "");

export async function bookingRequested(b: BookingRow) {
  const p = await propInfo(b);
  if (!p) return;
  await pushHosts(
    `push_requested:${b.id}`, "new_request", "New booking request",
    `${b.reference}: ${firstName(b.guest_name)}, ${p.name}, ${shortDate(b.check_in)} to ${shortDate(b.check_out)}, ${b.guests} guest${b.guests > 1 ? "s" : ""}`,
    "/admin", b.id,
  );
  const c = await contact();
  await queue(
    `requested:${b.id}`, "booking_requested", b.guest_email, `Booking request received – ${b.reference}`,
    layout(
      "We received your booking request",
      `Dear guest, thank you for choosing Lakeview Stay. We will check your request and, if the dates are free, email you a link to pay ${bdt(b.deposit_amount)}${b.balance_amount > 0 ? " (a 20% deposit)" : ""} and secure them. The dates are not reserved until then.`,
      rows(b, p),
      `Keep your reference ${b.reference}. Check its status at ${site()}/booking/status.${phoneSuffix(c, (x) => ` Questions? Call or WhatsApp ${x}.`)}`,
    ),
    c.email, b.id,
  );
  for (const adminTo of await adminRecipients()) {
    const r = rows(b, p);
    r.push(["Guest", b.guest_name], ["Email", b.guest_email], ["Phone", b.guest_phone], ["Message", b.guest_message ?? "—"]);
    await queue(
      `requested_host:${b.id}:${adminTo}`, "booking_requested_host", adminTo, `New booking request ${b.reference} – ${p.name}`,
      layout(`New booking request ${b.reference}`, "A new booking request is waiting for your review.", r, `Review it at ${site()}/admin/bookings/${b.id}`),
      b.guest_email, b.id,
    );
  }
}

const walletName = (method: string) => (method === "NAGAD" ? "Nagad" : method === "UPAY" ? "Upay" : "bKash");

/** "bKash, Nagad or Upay": the wallets the host has set a number for (all three when none is set). */
function wallets(to: PayTo): string {
  const set = [to.bkash_number && "bKash", to.nagad_number && "Nagad", to.upay_number && "Upay"].filter(Boolean) as string[];
  const names = set.length ? set : ["bKash", "Nagad", "Upay"];
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names.at(-1)}` : names[0];
}

/** Approved: ask the guest to pay the deposit (or the full amount for short stays). */
export async function paymentRequested(b: BookingRow, token: string) {
  const p = await propInfo(b);
  if (!p) return;
  const c = await contact();
  const to = await payTo();
  const r = rows(b, p);
  r.push([b.balance_amount > 0 ? "Pay now (20% deposit)" : "Pay now", bdt(b.deposit_amount)]);
  if (b.balance_amount > 0) r.push(["Pay at check-in", bdt(b.balance_amount)]);
  if (b.payment_expires_at) r.push(["Pay before", dhakaTime(b.payment_expires_at)]);
  if (to.bkash_number) r.push(["bKash (Send Money)", to.bkash_number]);
  if (to.nagad_number) r.push(["Nagad (Send Money)", to.nagad_number]);
  if (to.upay_number) r.push(["Upay (Send Money)", to.upay_number]);
  await queue(
    `pay_requested:${b.id}:${shortHash(token)}`, "payment_requested", b.guest_email, `Payment needed to confirm ${b.reference}`,
    layoutRowsButton(
      "Your dates are available. Please pay to confirm.",
      `Dear guest, we have approved your request for ${p.name}. We are holding the dates for you. Open the link below to pay ${bdt(b.deposit_amount)} by ${wallets(to)} (you can apply a coupon code there first), then enter your transaction ID (TrxID) on the same page. ${to.payment_instructions}`,
      r, "Pay now", payLink(b, token),
      `If we don't receive payment in time, the dates are released.${phoneSuffix(c, (x) => ` Questions? Call or WhatsApp ${x}.`)}`,
    ),
    c.email, b.id,
  );
}

export async function bookingRejected(b: BookingRow) {
  const p = await propInfo(b);
  if (!p) return;
  const c = await contact();
  const reason = b.cancel_reason ? ` Note from the host: ${b.cancel_reason}` : "";
  await queue(
    `rejected:${b.id}`, "booking_rejected", b.guest_email, `Booking request not accepted – ${b.reference}`,
    layout(
      "We can't accept your request",
      `Dear guest, we are sorry, but we can't accept your booking request ${b.reference} at ${p.name} for these dates.${reason}`,
      rows(b, p),
      `Nothing has been charged. You are welcome to request other dates at ${site()}.`,
    ),
    c.email, b.id,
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
  const r = rows(b, p);
  r.push(["Guest", b.guest_name], ["Expected amount", bdt(b.deposit_amount)], ["Method", method], ["Sender number", sender], ["TrxID", trxId]);
  const msg = layoutRowsButton(
    `Payment submitted for ${b.reference}`,
    "Check that this payment has arrived in your account, then verify it to confirm the booking.",
    r, "Verify payment", `${site()}/admin/payments`, "The booking is confirmed only after you verify the payment.",
  );
  for (const to of await adminRecipients()) {
    await queue(`pay_submitted:${b.id}:${trxId}:${to}`, "payment_submitted", to, `Payment to verify ${b.reference} – ${p.name}`, msg, b.guest_email, b.id);
  }
  // The guest's receipt: what they reported, and what happens next.
  const c = await contact();
  const g = rows(b, p);
  g.push(["Amount sent", bdt(b.deposit_amount)], ["Method", walletName(method)], ["From number", sender], ["Transaction ID", trxId]);
  await queue(
    `pay_received_guest:${b.id}:${trxId}`, "payment_received", b.guest_email, `We received your payment details – ${b.reference}`,
    layout(
      "Thank you, we are checking your payment",
      `Dear guest, we received your ${walletName(method)} payment details for ${p.name}. We check every payment, usually within a few hours, and will email you as soon as your booking is confirmed. Your dates stay held while we check.`,
      g,
      `Keep this email as your record.${phoneSuffix(c, (x) => ` Questions? Call or WhatsApp ${x}.`)}`,
    ),
    c.email, b.id,
  );
}

/** The host could not find the payment: ask the guest to check and resubmit. */
export async function paymentRejected(b: BookingRow, token: string) {
  const p = await propInfo(b);
  if (!p) return;
  const c = await contact();
  const r = rows(b, p);
  r.push(["Amount due", bdt(b.deposit_amount)]);
  if (b.payment_expires_at) r.push(["Pay before", dhakaTime(b.payment_expires_at)]);
  await queue(
    `pay_rejected:${b.id}:${shortHash(token)}`, "payment_rejected", b.guest_email, `Payment not verified – ${b.reference}`,
    layoutRowsButton(
      "We could not verify your payment",
      `Dear guest, we could not find a payment matching the transaction ID you gave for ${b.reference}. Please check the TrxID and amount, then submit again. Your dates are still held until the time below.`,
      r, "Submit payment again", payLink(b, token),
      c.phone ? `Need help? Call or WhatsApp ${c.phone}.` : "Reply to this email if you need help.",
    ),
    c.email, b.id,
  );
}

/** The guest didn't pay in time: the dates were released. */
export async function bookingExpired(b: BookingRow) {
  const p = await propInfo(b);
  if (!p) return;
  const c = await contact();
  await queue(
    `released:${b.id}`, "booking_released", b.guest_email, `Booking released – ${b.reference}`,
    layout(
      "Your booking was released",
      `Dear guest, we did not receive payment for ${b.reference} in time, so the dates have been released.`,
      rows(b, p),
      `If you already paid, please contact us right away${phoneSuffix(c, (x) => ` on ${x}`)} with your TrxID.`,
    ),
    c.email, b.id,
  );
}

/** Nobody answered the request within 24 hours. */
export async function requestExpired(b: BookingRow) {
  const p = await propInfo(b);
  if (!p) return;
  const c = await contact();
  await queue(
    `request_expired:${b.id}`, "request_expired", b.guest_email, `About your request ${b.reference}`,
    layout(
      "We could not reply to your request in time",
      `Dear guest, we are sorry: we were not able to reply to your request ${b.reference} for ${p.name} in time, so it has been closed. Nothing has been charged.`,
      rows(b, p),
      `If you still want to stay, please send a new request at ${site()}${phoneSuffix(c, (x) => ` or call us on ${x}`)}.`,
    ),
    c.email, b.id,
  );
}

/** The payment deadline is close (the link itself is only in the first email). */
export async function paymentReminder(b: BookingRow) {
  const p = await propInfo(b);
  if (!p || !b.payment_expires_at) return;
  const until = b.payment_expires_at;
  const c = await contact();
  const r = rows(b, p);
  r.push(["Amount due", bdt(b.deposit_amount)], ["Pay before", dhakaTime(until)]);
  await queue(
    `pay_reminder:${b.id}:${Math.floor(until.getTime() / 1000)}`, "payment_reminder", b.guest_email, `Reminder: payment for ${b.reference}`,
    layout(
      "Reminder: please pay to keep your dates",
      `Dear guest, we are still holding ${p.name} for you, but we have not received your payment yet. Please pay and enter your TrxID using the link in our earlier email, or sign in to your account at ${site()}/account.`,
      r, "If payment does not arrive in time, the dates are released.",
    ),
    c.email, b.id,
  );
}

export const statusLink = (b: BookingRow) => `${site()}/booking/status?ref=${encodeURIComponent(b.reference)}`;

type ConfirmedProp = PropInfo & {
  area: string; address_line: string; city: string;
  latitude: number | null; longitude: number | null; house_rules: string[];
};

/** Payment verified (or confirmed by the host): the guest's confirmation, with the booking number up front. */
export async function bookingConfirmed(b: BookingRow) {
  const p = await queryOne<ConfirmedProp>(
    "SELECT name, check_in_time, check_out_time, area, address_line, city, latitude, longitude, house_rules FROM properties WHERE id = $1",
    [b.property_id]).catch(() => null);
  if (!p) return;
  const c = await contact();
  const link = statusLink(b);
  // The guest has paid (or the host confirmed by hand), so the exact address can go in this email.
  // Until now it was deliberately withheld on the public site.
  const address = [p.address_line, p.area, p.city].filter((x) => x && x.trim()).join(", ");
  const map = p.latitude !== null && p.longitude !== null
    ? `https://www.google.com/maps/search/?api=1&query=${p.latitude},${p.longitude}`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address || p.name)}`;
  const rules = p.house_rules.filter((x) => x.trim()).slice(0, 8);
  // Money the host has verified; a booking confirmed by hand may have none yet.
  const paid = Number((await queryOne<{ s: number }>(
    "SELECT COALESCE(sum(amount), 0)::bigint AS s FROM payments WHERE booking_id = $1 AND review = 'VERIFIED'", [b.id]).catch(() => null))?.s ?? 0);
  const due = Math.max(0, b.total_amount - paid);
  const details: Rows = [
    ["Apartment", p.area ? `${p.name}, ${p.area}` : p.name],
    ["Address", address || "We will send the exact address on WhatsApp before your stay."],
    ["Check-in", `${longDate(b.check_in)}, from ${p.check_in_time}`],
    ["Check-out", `${longDate(b.check_out)}, by ${p.check_out_time}`],
    ["Stay", `${b.nights} night${b.nights > 1 ? "s" : ""}, ${b.guests} guest${b.guests > 1 ? "s" : ""}`],
  ];
  const money: Rows = [["Total for your stay", bdt(b.total_amount)]];
  if (b.discount_amount > 0 && b.coupon_code) money.push([`Coupon ${b.coupon_code}`, `−${bdt(b.discount_amount)} (already taken off)`]);
  if (paid > 0) money.push(["Paid", bdt(paid)]);
  money.push(due > 0 ? ["To pay at check-in", bdt(due)] : ["Left to pay", "Nothing, you are all paid"]);

  const td = (rows: Rows) => rows
    .map(([k, v]) => `<tr><td style="padding:7px 16px 7px 0;color:#777;vertical-align:top">${esc(k)}</td><td style="padding:7px 0;color:#202020;font-weight:600">${esc(v)}</td></tr>`)
    .join("");
  const h2 = (t: string) => `<h2 style="font-size:15px;color:#202020;margin:24px 0 4px">${esc(t)}</h2>`;
  const steps = [
    `12 hours before check-in we will email you how to get in, the Wi-Fi details and the map link.`,
    due > 0 ? `Please have ${bdt(due)} ready at check-in (cash, bKash, Nagad or Upay).` : `Your stay is fully paid, so there is nothing to pay on arrival.`,
    `Bring the photo ID you shared when booking. We check it at the door.`,
    `Need to change something? Reply to this email or contact us with your booking number.`,
  ];
  const html =
    `<div style="font-family:Montserrat,Arial,sans-serif;background:#F8F4EC;padding:24px"><div style="max-width:560px;margin:auto;background:#fff;border-radius:16px;padding:28px">` +
    `<div style="font-size:22px;font-weight:800;color:#202020">Lakeview <span style="color:#B51F26">Stay</span></div>` +
    `<h1 style="font-size:22px;color:#202020;margin:22px 0 8px">Your booking is confirmed</h1>` +
    `<p style="color:#444;line-height:1.6;margin:0">Dear guest, ${paid > 0 ? "thank you. We have received your payment and your" : "good news: your"} stay at ${esc(p.name)} is confirmed. We can't wait to welcome you.</p>` +
    `<div style="margin:22px 0;padding:18px;border:2px dashed #B51F26;border-radius:14px;text-align:center;background:#FFF7F6">` +
    `<div style="font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#B51F26;font-weight:700">Your booking number</div>` +
    `<div style="font-family:'Courier New',monospace;font-size:28px;font-weight:800;color:#202020;letter-spacing:.06em;margin-top:6px">${esc(b.reference)}</div>` +
    `<div style="font-size:13px;color:#777;margin-top:6px">Keep this number. You need it, with your email, to check your booking.</div></div>` +
    `<p style="margin:0 0 8px;text-align:center"><a href="${esc(link)}" style="display:inline-block;background:#B51F26;color:#fff;text-decoration:none;font-weight:700;padding:12px 24px;border-radius:999px">View my booking</a></p>` +
    h2("Your stay") + `<table style="font-size:14px">${td(details)}</table>` +
    `<p style="margin:10px 0 0"><a href="${esc(map)}" style="color:#B51F26;font-weight:700">Open the address in Google Maps</a></p>` +
    (rules.length ? h2("House rules") + `<ul style="color:#444;font-size:14px;line-height:1.6;padding-left:20px;margin:6px 0">${rules.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "") +
    h2("Payment") + `<table style="font-size:14px">${td(money)}</table>` +
    h2("What happens next") + `<ol style="color:#444;font-size:14px;line-height:1.6;padding-left:20px;margin:6px 0">${steps.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>` +
    `<p style="color:#777;font-size:13px;line-height:1.6;margin-top:22px">Check your booking any time at ${esc(site())}/booking/status with your booking number and this email address.` +
    `${esc(phoneSuffix(c, (x) => ` Questions? Call or WhatsApp us on ${x}.`))}</p>` +
    `<p style="color:#444;font-size:14px;margin-top:18px">See you soon,<br><b>The Lakeview Stay team</b></p></div></div>`;
  const text = [
    "Your booking is confirmed",
    "",
    `Dear guest, ${paid > 0 ? "thank you. We have received your payment and your" : "good news: your"} stay at ${p.name} is confirmed. We can't wait to welcome you.`,
    "",
    `YOUR BOOKING NUMBER: ${b.reference}`,
    "Keep this number. You need it, with your email, to check your booking.",
    `View my booking: ${link}`,
    "",
    "Your stay",
    ...details.map(([k, v]) => `${k}: ${v}`),
    `Map: ${map}`,
    "",
    ...(rules.length ? ["House rules", ...rules.map((x) => `- ${x}`), ""] : []),
    "Payment",
    ...money.map(([k, v]) => `${k}: ${v}`),
    "",
    "What happens next",
    ...steps.map((x, n) => `${n + 1}. ${x}`),
    "",
    `Check your booking any time at ${site()}/booking/status with your booking number and this email address.${phoneSuffix(c, (x) => ` Questions? Call or WhatsApp us on ${x}.`)}`,
    "",
    "See you soon,",
    "The Lakeview Stay team",
  ].join("\n");
  await queue(`confirmed:${b.id}`, "booking_confirmed", b.guest_email, `Booking confirmed – your booking number is ${b.reference}`, [html, text], c.email, b.id);
}

export async function bookingCancelled(b: BookingRow) {
  const p = await propInfo(b);
  if (!p) return;
  const c = await contact();
  const reason = b.cancel_reason ? ` Reason: ${b.cancel_reason}` : "";
  await queue(
    `cancelled:${b.id}:${b.cancelled_at ? Math.floor(b.cancelled_at.getTime() / 1000) : 0}`, "booking_cancelled", b.guest_email,
    `Booking cancelled – ${b.reference}`,
    layout(
      "Your booking has been cancelled",
      `Dear guest, your booking ${b.reference} at ${p.name} has been cancelled.${reason}`,
      rows(b, p),
      `If you think this is a mistake, please contact us${phoneSuffix(c, (x) => ` on ${x}`)}.`,
    ),
    c.email, b.id,
  );
}

/** A guest withdrew their own pending request: tell the guest and the host. */
export async function bookingWithdrawn(b: BookingRow) {
  const p = await propInfo(b);
  if (!p) return;
  const c = await contact();
  await queue(
    `withdrawn:${b.id}`, "booking_withdrawn", b.guest_email, `Request withdrawn – ${b.reference}`,
    layout(
      "Your request has been withdrawn",
      `Dear guest, you withdrew your booking request ${b.reference} at ${p.name}. Nothing else is needed.`,
      rows(b, p), "We hope to host you another time.",
    ),
    c.email, b.id,
  );
  for (const adminTo of await adminRecipients()) {
    const r = rows(b, p);
    r.push(["Guest", b.guest_name], ["Email", b.guest_email]);
    await queue(
      `withdrawn_host:${b.id}:${adminTo}`, "booking_withdrawn_host", adminTo, `Request withdrawn ${b.reference} – ${p.name}`,
      layout(
        `Request ${b.reference} withdrawn by the guest`,
        "The guest withdrew this request from their account. The dates are free again. No action is needed.",
        r, `See it at ${site()}/admin/bookings/${b.id}`,
      ),
      b.guest_email, b.id,
    );
  }
}

// Account emails go out directly (no outbox): they carry short-lived secrets and can be re-requested.
async function sendDirect(to: string, subject: string, [html, text]: [string, string]) {
  const o = await deliverEmail(to, subject, html, text, (await contact()).email || null);
  if (o.kind === "failed") console.error("email send failed:", subject, o.why);
}

export async function guestVerifyEmail(to: string, name: string, token: string) {
  await sendDirect(to, "Confirm your Lakeview Stay account", layoutWithButton(
    "Confirm your email",
    `Dear guest, welcome to Lakeview Stay. Please confirm your email address to finish creating your account.`,
    "Confirm email", `${site()}/account/verify?token=${token}`,
    "This link expires in 24 hours. If you didn't create an account, you can ignore this email.",
  ));
}

export async function guestResetEmail(to: string, name: string, token: string) {
  await sendDirect(to, "Reset your Lakeview Stay password", layoutWithButton(
    "Reset your password",
    `Dear guest, we received a request to reset your Lakeview Stay password.`,
    "Choose a new password", `${site()}/account/reset?token=${token}`,
    "This link expires in 1 hour and can be used once. If you didn't ask for this, you can ignore this email; your password won't change.",
  ));
}

export async function guestAlreadyRegistered(to: string) {
  await sendDirect(to, "Your Lakeview Stay account", layoutWithButton(
    "You already have an account",
    `Dear guest, someone (probably you) tried to create a Lakeview Stay account with this email, but you already have one.`,
    "Sign in", `${site()}/account/login`,
    `Forgot your password? Reset it at ${site()}/account/forgot.`,
  ));
}

export const reviewLink = (b: BookingRow, token: string) => `${site()}/review/${b.reference}?t=${token}`;

/** Two hours after checkout: ask the guest how the stay was. The link belongs to this booking, so the review is filed under this apartment. */
export async function reviewRequested(b: BookingRow, token: string) {
  const p = await propInfo(b);
  if (!p) return;
  const c = await contact();
  const wa = whatsappLink(c.whatsapp || c.phone, `Hi, about my stay at ${p.name} (booking ${b.reference})`);
  await queue(
    `review_request:${b.id}`, "review_request", b.guest_email, `How was your stay at ${p.name}?`,
    guestEmail({
      title: `How was your stay at ${p.name}?`,
      intro: `Dear ${firstName(b.guest_name)}, thank you for staying at ${p.name} (${longDate(b.check_in)} to ${longDate(b.check_out)}). We hope you had a comfortable stay. Would you tell us how it went? It takes a minute: choose a star rating and write a few words. With your permission we may show it on our website.`,
      rows: [],
      buttons: [{ label: `Review ${p.name}`, link: reviewLink(b, token) }, ...(wa ? [{ label: "Something to tell us? WhatsApp", link: wa, alt: true }] : [])],
      footer: `This review link is just for your stay at ${p.name} (booking ${b.reference}).`,
      c,
    }),
    c.email, b.id,
  );
}

/** A guest sent a review: tell the hosts it is waiting to be published. */
export async function reviewSubmitted(bookingId: string, reference: string, propertyName: string, guestName: string, rating: number) {
  const title = "New guest review";
  const body = `${reference}: ${guestName} gave ${propertyName} ${rating} star${rating > 1 ? "s" : ""}. It stays hidden until you publish it in Reviews.`;
  const link = `${site()}/admin/reviews`;
  await notifyHosts(
    { key: `review_submitted:${bookingId}`, kind: "review_submitted", title, body, url: "/admin/reviews", bookingId, isAlert: false },
    {
      subject: `New review from ${guestName} – ${propertyName}`,
      html: `<p><b>${esc(title)}</b></p><p>${esc(body)}</p><p><a href="${esc(link)}">Open Reviews</a></p>`,
      text: `${title}\n\n${body}\n\nOpen Reviews: ${link}`,
    },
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

type Btn = { label: string; link: string; alt?: boolean };

/** The guest-stay emails (arrival, checkout, review): rows, one or more buttons, and the WhatsApp line. */
function guestEmail(o: { title: string; intro: string; rows: Rows; list?: [string, string[]]; buttons: Btn[]; footer: string; c: Contact }): [string, string] {
  const wa = whatsappLink(o.c.whatsapp || o.c.phone);
  const phone = o.c.phone || o.c.whatsapp;
  const help = phone ? `Need anything? Call or WhatsApp us on ${phone}${wa ? ` (${wa.replace(/\?text=$/, "")})` : ""}.` : "";
  const td = o.rows
    .map(([k, v]) => `<tr><td style="padding:7px 16px 7px 0;color:#777;vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="padding:7px 0;color:#202020;font-weight:600;white-space:pre-line">${esc(v)}</td></tr>`)
    .join("");
  const btn = (b: Btn) => b.alt
    ? `<a href="${esc(b.link)}" style="display:inline-block;margin:4px 8px 4px 0;background:#fff;color:#1F7A4D;border:2px solid #1F7A4D;text-decoration:none;font-weight:700;padding:10px 20px;border-radius:999px">${esc(b.label)}</a>`
    : `<a href="${esc(b.link)}" style="display:inline-block;margin:4px 8px 4px 0;background:#B51F26;color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px">${esc(b.label)}</a>`;
  const list = o.list && o.list[1].length
    ? `<h2 style="font-size:15px;color:#202020;margin:22px 0 4px">${esc(o.list[0])}</h2><ul style="color:#444;font-size:14px;line-height:1.6;padding-left:20px;margin:6px 0">${o.list[1].map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`
    : "";
  const html =
    `<div style="font-family:Montserrat,Arial,sans-serif;background:#F8F4EC;padding:24px"><div style="max-width:560px;margin:auto;background:#fff;border-radius:16px;padding:28px">` +
    `<div style="font-size:22px;font-weight:800;color:#202020">Lakeview <span style="color:#B51F26">Stay</span></div>` +
    `<h1 style="font-size:21px;color:#202020;margin:20px 0 8px">${esc(o.title)}</h1><p style="color:#444;line-height:1.6;margin:0">${esc(o.intro)}</p>` +
    (td ? `<table style="font-size:14px;margin:16px 0">${td}</table>` : "") +
    `<p style="margin:18px 0">${o.buttons.map(btn).join("")}</p>` + list +
    (help ? `<p style="color:#444;font-size:14px;line-height:1.6;margin-top:20px">${esc(help)}</p>` : "") +
    `<p style="color:#777;font-size:13px;line-height:1.6">${esc(o.footer)}</p>` +
    `<p style="color:#444;font-size:14px;margin-top:18px">Warm regards,<br><b>The Lakeview Stay team</b></p></div></div>`;
  const text = [
    o.title, "", o.intro, "",
    ...o.rows.map(([k, v]) => `${k}: ${v}`),
    ...(o.rows.length ? [""] : []),
    ...o.buttons.map((b) => `${b.label}: ${b.link}`), "",
    ...(o.list && o.list[1].length ? [o.list[0], ...o.list[1].map((x) => `- ${x}`), ""] : []),
    ...(help ? [help, ""] : []),
    o.footer, "", "Warm regards,", "The Lakeview Stay team",
  ].join("\n");
  return [html, text];
}

/** 12 hours before check-in (or straight away if confirmed later): address, how to get in, Wi-Fi and the map link. */
export async function checkInDetails(b: BookingRow) {
  const p = await arrivalInfo(b);
  if (!p) return;
  const c = await contact();
  const r: Rows = [
    ["Booking number", b.reference],
    ["Apartment", p.name],
    ["Address", fullAddress(p) || "We will send it on WhatsApp"],
  ];
  if (p.unit_details) r.push(["Flat", p.unit_details]);
  if (p.access_instructions) r.push(["Getting in", p.access_instructions]);
  if (p.wifi_name) r.push(["Wi-Fi name", p.wifi_name]);
  if (p.wifi_password) r.push(["Wi-Fi password", p.wifi_password]);
  r.push(["Check-in", `${longDate(b.check_in)}, from ${p.check_in_time}`], ["Check-out", `${longDate(b.check_out)}, by ${p.check_out_time}`]);
  if (b.balance_amount > 0) r.push(["To pay at check-in", bdt(b.balance_amount)]);
  const wa = whatsappLink(c.whatsapp || c.phone, `Hi, I am on my way to ${p.name} (booking ${b.reference})`);
  await queue(
    `checkin:${b.id}:${b.check_in}`, "check_in", b.guest_email, `Check-in details for ${p.name} – ${shortDate(b.check_in)}`,
    guestEmail({
      title: "Apartment address & check-in details",
      intro: `Dear ${firstName(b.guest_name)}, your stay at ${p.name} starts ${longDate(b.check_in)} from ${p.check_in_time}. Here is everything you need to find the apartment and get in. Please keep this email private.`,
      rows: r,
      buttons: [{ label: "Open in Google Maps", link: mapLink(p) }, ...(wa ? [{ label: "WhatsApp us", link: wa, alt: true }] : [])],
      list: ["House rules", p.house_rules.filter((x) => x.trim()).slice(0, 8)],
      footer: "Please let us know if you need any help finding the apartment. Have a comfortable stay!",
      c,
    }),
    c.email, b.id,
  );
}

/** 12 hours before check-out: the time, what to do before leaving, and how to ask for a later check-out. */
export async function checkOutReminder(b: BookingRow) {
  const p = await arrivalInfo(b);
  if (!p) return;
  const c = await contact();
  const keys = /\bkeys?\b/i.test(p.access_instructions);
  const steps = [
    "Switch off the lights, fans and air conditioning.",
    "Close the windows and the balcony door.",
    keys ? "Lock the door and hand the keys back to the security guard." : "Make sure the door is locked behind you.",
    "Take a last look for chargers, passports and clothes.",
  ];
  const wa = whatsappLink(c.whatsapp || c.phone, `Hi, about check-out from ${p.name} (booking ${b.reference})`);
  await queue(
    `checkout:${b.id}:${b.check_out}`, "check_out", b.guest_email, `Check-out reminder – ${p.name}, ${shortDate(b.check_out)} by ${p.check_out_time}`,
    guestEmail({
      title: "A reminder about your check-out",
      intro: `Dear ${firstName(b.guest_name)}, we hope you are enjoying ${p.name}. Your check-out is ${longDate(b.check_out)} by ${p.check_out_time}. Want to stay longer or leave a little later? Message us on WhatsApp and we will check if the apartment is free.`,
      rows: [["Booking number", b.reference], ["Apartment", p.name], ["Check-out", `${longDate(b.check_out)}, by ${p.check_out_time}`]],
      buttons: wa ? [{ label: "WhatsApp us", link: wa, alt: true }] : [],
      list: ["Before you leave", steps],
      footer: "Thank you for staying with us. Safe travels!",
      c,
    }),
    c.email, b.id,
  );
}

/** After a guest confirms their email address: a short welcome from hello@. */
export async function guestWelcome(to: string) {
  await sendDirect(to, "Welcome to Lakeview Stay", layoutWithButton(
    "Your account is ready",
    `Dear guest, welcome to Lakeview Stay. Your email is confirmed. From your account you can see your bookings, pay for approved requests and leave a review after your stay.`,
    "Browse apartments", `${site()}/properties`,
    "Questions about a stay? Just reply to this email.",
  ));
}

// ---------------------------------------------------------------- guest cancellations, date changes, refunds

const accountLink = (b: BookingRow) => `${site()}/account/bookings/${b.reference}`;

async function hostNotice(key: string, kind: string, b: BookingRow, title: string, body: string, isAlert = false) {
  const link = `${site()}/admin/bookings/${b.id}`;
  await notifyHosts(
    { key, kind, title, body, url: `/admin/bookings/${b.id}`, bookingId: b.id, isAlert },
    {
      subject: `${title} – ${b.reference}`,
      html: `<p><b>${esc(title)}</b></p><p>${esc(body)}</p><p><a href="${esc(link)}">Open the booking</a></p>`,
      text: `${title}\n\n${body}\n\nOpen the booking: ${link}`,
    },
  );
}

/** A guest cancelled a paid or confirmed booking from their account. */
export async function guestCancelled(b: BookingRow, refund: number, percent: number) {
  const p = await propInfo(b);
  if (!p) return;
  const c = await contact();
  const money = refund > 0
    ? `Under our cancellation policy you get ${percent}% back: ${bdt(refund)}. We will send it by bKash, Nagad or Upay to the number you paid from, usually within 3 working days, and email you when it is sent.`
    : "There was no payment to refund.";
  await queue(
    `guest_cancelled:${b.id}`, "guest_cancelled", b.guest_email, `Booking cancelled – ${b.reference}`,
    guestEmail({
      title: "Your booking is cancelled",
      intro: `Dear ${firstName(b.guest_name)}, as you asked, your booking ${b.reference} at ${p.name} (${longDate(b.check_in)} to ${longDate(b.check_out)}) is cancelled. ${money}`,
      rows: [["Booking number", b.reference], ["Apartment", p.name], ["Refund", refund > 0 ? `${bdt(refund)} (${percent}%)` : "None"]],
      buttons: [{ label: "View my booking", link: accountLink(b) }],
      footer: "We hope to host you another time.",
      c,
    }),
    c.email, b.id,
  );
  await hostNotice(`guest_cancelled_host:${b.id}`, "guest_cancelled_host", b, `Guest cancelled ${b.reference}`,
    `${b.guest_name} cancelled ${p.name}, ${shortDate(b.check_in)} to ${shortDate(b.check_out)}. The dates are free again. ` +
    (refund > 0 ? `Refund due: ${bdt(refund)} (${percent}%). Send it and press "Refund sent" on the booking.` : "No refund is due."), refund > 0);
}

type ChangeInfo = { id: string; checkIn: string; checkOut: string; oldCheckIn: string; oldCheckOut: string; difference: number; expiresAt: Date | null };
type PlanInfo = { newTotal: number; refund: number; payNow: number; nights: number };

/** The guest's new dates are in place (cheaper or same price at once, or after the host verified the difference). */
export async function dateChanged(b: BookingRow, ch: ChangeInfo, x: PlanInfo) {
  const p = await propInfo(b);
  if (!p) return;
  const c = await contact();
  const money = x.refund > 0
    ? ` The new stay costs less, so we will refund ${bdt(x.refund)} to the number you paid from and email you when it is sent.`
    : ch.difference > 0 ? ` Thank you, we received the ${bdt(ch.difference)} difference.` : "";
  await queue(
    `date_changed:${ch.id}`, "date_changed", b.guest_email, `New dates confirmed – ${b.reference}`,
    guestEmail({
      title: "Your new dates are confirmed",
      intro: `Dear ${firstName(b.guest_name)}, your stay at ${p.name} has moved to ${longDate(ch.checkIn)} – ${longDate(ch.checkOut)}.${money}`,
      rows: [
        ["Booking number", b.reference], ["Apartment", p.name],
        ["Check-in", `${longDate(ch.checkIn)}, from ${p.check_in_time}`], ["Check-out", `${longDate(ch.checkOut)}, by ${p.check_out_time}`],
        ["Nights", String(x.nights)], ["New total", bdt(x.newTotal)],
        ...(b.balance_amount > 0 ? [["To pay at check-in", bdt(b.balance_amount)] as [string, string]] : []),
        ["Before", `${shortDate(ch.oldCheckIn)} – ${shortDate(ch.oldCheckOut)}`],
      ],
      buttons: [{ label: "View my booking", link: accountLink(b) }],
      footer: "We will email you the check-in details 12 hours before your new check-in.",
      c,
    }),
    c.email, b.id,
  );
  await hostNotice(`date_changed_host:${ch.id}`, "date_changed_host", b, `${b.reference} moved to new dates`,
    `${b.guest_name} moved ${p.name} from ${shortDate(ch.oldCheckIn)}–${shortDate(ch.oldCheckOut)} to ${shortDate(ch.checkIn)}–${shortDate(ch.checkOut)}. ` +
    (x.refund > 0 ? `Refund due: ${bdt(x.refund)}.` : ch.difference > 0 ? `Difference ${bdt(ch.difference)} received.` : "Same price."), x.refund > 0);
}

/** New dates cost more: they are held while the guest pays the difference. */
export async function changeAwaitingPayment(b: BookingRow, ch: ChangeInfo) {
  const p = await propInfo(b);
  if (!p) return;
  const c = await contact();
  await queue(
    `change_pay:${ch.id}`, "change_awaiting_payment", b.guest_email, `Pay ${bdt(ch.difference)} to confirm your new dates – ${b.reference}`,
    guestEmail({
      title: "Your new dates are held",
      intro: `Dear ${firstName(b.guest_name)}, we are holding ${longDate(ch.checkIn)} – ${longDate(ch.checkOut)} at ${p.name} for you. The new stay costs ${bdt(ch.difference)} more. Please pay it by bKash, Nagad or Upay${ch.expiresAt ? ` before ${dhakaTime(ch.expiresAt)}` : ""} and enter the transaction ID on your booking page. Until we confirm, your current dates stay as they are.`,
      rows: [["Booking number", b.reference], ["Amount to pay", bdt(ch.difference)], ["Current dates", `${shortDate(ch.oldCheckIn)} – ${shortDate(ch.oldCheckOut)}`]],
      buttons: [{ label: "Pay and confirm", link: accountLink(b) }],
      footer: "If you change your mind, you can withdraw the change on your booking page.",
      c,
    }),
    c.email, b.id,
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
  const c = await contact();
  await queue(
    `change_rejected:${ch.id}`, "change_rejected", b.guest_email, `Date change not made – ${b.reference}`,
    guestEmail({
      title: "We could not change your dates",
      intro: `Dear ${firstName(b.guest_name)}, we could not move your stay at ${p.name} to ${longDate(ch.checkIn)} – ${longDate(ch.checkOut)}. Your booking stays on ${longDate(b.check_in)} – ${longDate(b.check_out)}. If you sent money for the change, we will return it; please contact us if you have questions.`,
      rows: [["Booking number", b.reference], ["Your dates", `${shortDate(b.check_in)} – ${shortDate(b.check_out)}`]],
      buttons: [{ label: "View my booking", link: accountLink(b) }],
      footer: "",
      c,
    }),
    c.email, b.id,
  );
}

/** The host sent the refund. */
export async function refundSentEmail(b: BookingRow, amount: number, method: string) {
  const p = await propInfo(b);
  if (!p) return;
  const c = await contact();
  const how = ({ BKASH: "bKash", NAGAD: "Nagad", UPAY: "Upay", CASH: "cash", BANK_TRANSFER: "bank transfer" } as Record<string, string>)[method] ?? method;
  await queue(
    `refund_sent:${b.id}:${b.refund_sent_at ? Math.floor(b.refund_sent_at.getTime() / 1000) : 0}`, "refund_sent", b.guest_email, `Refund sent – ${b.reference}`,
    guestEmail({
      title: "Your refund is on its way",
      intro: `Dear ${firstName(b.guest_name)}, we have sent your refund of ${bdt(amount)} for booking ${b.reference} at ${p.name} by ${how}.${b.refund_note ? ` Note: ${b.refund_note}` : ""}`,
      rows: [["Booking number", b.reference], ["Refund", bdt(amount)], ["Sent by", how]],
      buttons: [{ label: "View my booking", link: accountLink(b) }],
      footer: "If it has not arrived within a day, please contact us.",
      c,
    }),
    c.email, b.id,
  );
}
