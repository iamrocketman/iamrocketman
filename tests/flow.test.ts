import { describe, expect, it } from "vitest";
import { query, queryOne } from "@/server/db";
import { addDays } from "@/server/dates";
import { createBooking } from "@/server/booking/service";
import { addExternalEvent, makeProperty, stay } from "./helpers";
import { call, freshDatabasePerTest, outbox, signIn, type Resp } from "./http";

// approval, payment, verification, coupons and roles.

freshDatabasePerTest();

const setWallets = () => query("UPDATE site_settings SET bkash_number = '+8801711000000', nagad_number = '' WHERE id = 1");
const day = (n: number) => addDays("2030-01-10", n);

async function request(p: string, ci: string, co: string, email: string) {
  return (await createBooking({ ...stay(p, ci, co), guestEmail: email }, "WEBSITE", false)).id;
}
const reference = async (id: string) => (await queryOne<{ reference: string }>("SELECT reference FROM bookings WHERE id = $1", [id]))!.reference;
const post = (cookie: string, id: string, action: string, b: unknown = {}) => call("POST", `/api/admin/bookings/${id}/${action}`, b, cookie);

/** The `t=` secret from the `skip`-th email to `to` whose subject contains `subject`. */
function payToken(to: string, subject: string, skip = 0) {
  const m = outbox.emails.filter((e) => e.to === to && e.subject.includes(subject))[skip];
  if (!m) throw new Error(`no '${subject}' email to ${to}`);
  return m.text.slice(m.text.indexOf("?t=") + 3).split(/\s/)[0];
}
/** The payment page's API call: the secret travels in a header, never the URL. */
const viewPay = (ref: string, token?: string) => call("GET", `/api/pay/${ref}`, undefined, null, null, token ? { "x-pay-token": token } : {});
const pay = (ref: string, b: Record<string, unknown>) => call("POST", `/api/pay/${ref}`, b);
const tokenOf = (link: string) => link.slice(link.indexOf("?t=") + 3);
const coupon = (cookie: string, b: unknown) => call("POST", "/api/admin/coupons", b, cookie);
const apply = (r: string, t: string, code: string | null) => call("POST", `/api/pay/${r}/coupon`, { t, code });

describe("approval and payment", () => {
  it("full flow with deposit, balance and idempotent actions", async () => {
    const host = await signIn("ADMIN", "host@example.com");
    const p = await makeProperty();
    await query(
      "UPDATE properties SET address_line = 'House 12, Road 7', area = 'Uttara Sector 10', city = 'Dhaka', latitude = 23.87, longitude = 90.39, house_rules = '{No smoking,No parties}' WHERE id = $1",
      [p]);
    // 7 nights at 5000 + 1000 cleaning = 36000; deposit 20% = 7200
    const id = await request(p, "2031-03-01", "2031-03-08", "guest@example.com");
    const ref = await reference(id);
    let r = await post(host, id, "approve");
    expect([r.status, r.json().code]).toEqual([422, "PAYMENT_NUMBERS_MISSING"]);
    await setWallets();
    expect((await post(host, id, "verify-payment")).json().code).toBe("ALREADY_HANDLED");
    r = await post(host, id, "approve");
    expect(r.status, r.text).toBe(200);
    expect([r.json().status, r.json().depositAmount, r.json().balanceAmount]).toEqual(["AWAITING_PAYMENT", 7200, 28800]);
    r = await post(host, id, "approve");
    expect([r.status, r.json().code, r.json().data.status]).toEqual([409, "ALREADY_HANDLED", "AWAITING_PAYMENT"]);
    expect((await post(host, id, "reject")).status).toBe(409);
    expect((await post(host, id, "verify-payment")).status).toBe(409);
    // the payment page needs the emailed secret
    const token = payToken("guest@example.com", "Payment needed");
    expect((await call("GET", `/api/pay/${ref}`)).status).toBe(404);
    expect((await viewPay(ref, "wrong")).status).toBe(404);
    r = await viewPay(ref, token);
    expect(r.status, r.text).toBe(200);
    expect([r.json().depositAmount, r.json().bkashNumber]).toEqual([7200, "+8801711000000"]);
    // bad input is per-field; a client-sent amount is ignored
    r = await pay(ref, { t: token, method: "PAYPAL", senderNumber: "12", trxId: "x!" });
    expect(r.status).toBe(422);
    expect(Object.keys(r.json().errors).sort()).toEqual(["method", "senderNumber", "trxId"]);
    r = await pay(ref, { t: token, method: "bkash", senderNumber: "01811 222333", trxId: "9ab3 cd45ef", amount: 1 });
    expect(r.status, r.text).toBe(200);
    expect([r.json().status, r.json().submittedTrxId]).toEqual(["PAYMENT_SUBMITTED", "9AB3CD45EF"]);
    expect(outbox.emails.find((m) => m.to === "guest@example.com" && m.subject.startsWith("We received your payment details"))?.text).toContain("9AB3CD45EF");
    const pm = (await queryOne<{ amount: number; review: string }>("SELECT amount, review FROM payments WHERE booking_id = $1", [id]))!;
    expect([pm.amount, pm.review]).toEqual([7200, "SUBMITTED"]);
    expect((await pay(ref, { t: token, method: "BKASH", senderNumber: "01811222333", trxId: "OTHER12345" })).json().code).toBe("ALREADY_HANDLED");
    // an unverified payment does not count as paid
    let d = (await call("GET", `/api/admin/bookings/${id}`, undefined, host)).json();
    expect([d.amountPaid, d.booking.paymentStatus]).toEqual([0, "UNPAID"]);
    expect((await call("GET", "/api/admin/payments-to-verify", undefined, host)).json()[0].payment.trxId).toBe("9AB3CD45EF");
    expect((await call("GET", "/api/admin/counts", undefined, host)).json().paymentsToVerify).toBe(1);
    // host can't find it: back to awaiting payment with a fresh link; the old link stops working
    r = await post(host, id, "reject-payment");
    expect(r.json().status, r.text).toBe("AWAITING_PAYMENT");
    const token2 = payToken("guest@example.com", "Payment not verified");
    expect(token2).not.toBe(token);
    expect((await viewPay(ref, token)).status).toBe(404);
    expect((await pay(ref, { t: token2, method: "BKASH", senderNumber: "01811222333", trxId: "9AB3CD45EF" })).json().code).toBe("DUPLICATE_TRX_ID");
    r = await pay(ref, { t: token2, method: "upay", senderNumber: "01811222333", trxId: "NEWTRX7788" });
    expect(r.status, r.text).toBe(200);
    expect((await queryOne<{ method: string }>("SELECT method FROM payments WHERE trx_id = $1", ["NEWTRX7788"]))!.method).toBe("UPAY");
    r = await post(host, id, "verify-payment");
    expect(r.json().status, r.text).toBe("CONFIRMED");
    const conf = outbox.emails.find((m) => m.to === "guest@example.com" && m.subject === `Booking confirmed – your booking number is ${ref}`);
    expect(conf?.text).toContain(`Your booking number\n${ref}`);
    expect(conf?.text).toContain(`/booking/status?ref=${ref}`);
    expect(conf?.text).toContain("Paid: ");
    // The full address, map and house rules arrive with the confirmation, right after payment is verified.
    expect(conf?.text).toContain("Address: House 12, Road 7, Uttara Sector 10, Dhaka");
    expect(conf?.text).toContain("Open the address in Google Maps: https://www.google.com/maps/search/?api=1&query=23.87,90.39");
    expect(conf?.text).toContain("House rules");
    expect(conf?.text).toContain("No smoking");
    expect((await post(host, id, "verify-payment")).json().code).toBe("ALREADY_HANDLED");
    d = (await call("GET", `/api/admin/bookings/${id}`, undefined, host)).json();
    expect([d.amountPaid, d.booking.paymentStatus]).toEqual([7200, "PARTIALLY_PAID"]);
    // balance at check-in: the server works out the amount
    r = await post(host, id, "balance-received", { method: "CASH", amount: 5 });
    expect(r.status, r.text).toBe(200);
    d = (await call("GET", `/api/admin/bookings/${id}`, undefined, host)).json();
    expect([d.amountPaid, d.booking.paymentStatus]).toEqual([36000, "PAID"]);
    expect((await post(host, id, "balance-received")).status).toBe(409);
    const actions = d.auditLog.map((a: { action: string }) => a.action);
    for (const a of ["booking.approved", "payment.submitted", "payment.rejected", "payment.verified", "payment.balance_received"]) expect(actions).toContain(a);
  });

  it("short stays pay in full, and rejection emails the guest", async () => {
    const host = await signIn("ADMIN", "host@example.com");
    await setWallets();
    const p = await makeProperty();
    const a = await request(p, "2031-04-01", "2031-04-03", "a@example.com");
    const r = (await post(host, a, "approve")).json();
    expect([r.depositAmount, r.balanceAmount]).toEqual([11000, 0]);
    const b = await request(p, "2031-05-01", "2031-05-03", "b@example.com");
    expect((await post(host, b, "reject", { reason: "Maintenance" })).json().status).toBe("REJECTED");
    expect((await post(host, b, "approve")).json().code).toBe("ALREADY_HANDLED");
    expect(outbox.emails.some((m) => m.to === "b@example.com" && m.subject.includes("not accepted") && m.text.includes("Maintenance"))).toBe(true);
  });

  it("approving holds the dates, so an overlapping request cannot be approved", async () => {
    const host = await signIn("ADMIN", "host@example.com");
    await setWallets();
    const p = await makeProperty();
    const first = await request(p, "2031-06-01", "2031-06-04", "a@example.com");
    const second = await request(p, "2031-06-03", "2031-06-06", "b@example.com");
    let inbox = (await call("GET", "/api/admin/inbox", undefined, host)).json();
    expect(inbox.pending.length).toBe(2);
    expect(inbox.pending.every((i: { availability: string }) => i.availability === "free")).toBe(true);
    expect((await post(host, first, "approve")).status).toBe(200);
    inbox = (await call("GET", "/api/admin/inbox", undefined, host)).json();
    expect(inbox.pending[0].availability).toBe("clash");
    expect(inbox.awaitingPayment.length).toBe(1);
    const r = await post(host, second, "approve");
    expect([r.status, r.json().code]).toEqual([409, "DATES_UNAVAILABLE"]);
  });

  it("an Airbnb booking blocks approval", async () => {
    const host = await signIn("ADMIN", "host@example.com");
    await setWallets();
    const p = await makeProperty();
    const id = await request(p, "2031-07-01", "2031-07-04", "a@example.com");
    await addExternalEvent(p, "2031-07-03", "2031-07-05");
    const r = await post(host, id, "approve");
    expect([r.status, r.json().code]).toEqual([409, "DATES_UNAVAILABLE"]);
    expect((await queryOne<{ status: string }>("SELECT status FROM bookings WHERE id = $1", [id]))!.status).toBe("PENDING_APPROVAL");
    expect((await queryOne<{ n: number }>("SELECT count(*)::int AS n FROM audit_logs WHERE action = 'booking.approve_blocked_by_clash'"))!.n).toBe(1);
  });

  it("an unpaid hold expires and frees the dates", async () => {
    const host = await signIn("ADMIN", "host@example.com");
    await setWallets();
    const p = await makeProperty();
    const id = await request(p, "2031-02-01", "2031-02-04", "a@example.com");
    expect((await post(host, id, "approve")).status).toBe(200);
    const token = payToken("a@example.com", "Payment needed");
    const ref = await reference(id);
    const s = stay(p, "2031-02-02", "2031-02-05");
    await expect(createBooking(s, "WEBSITE", false)).rejects.toThrow();
    await query("UPDATE bookings SET payment_expires_at = now() - interval '1 minute' WHERE id = $1", [id]);
    const r = await pay(ref, { t: token, method: "BKASH", senderNumber: "01811222333", trxId: "LATE123456" });
    expect([r.status, r.json().code]).toEqual([409, "PAYMENT_WINDOW_CLOSED"]);
    expect((await queryOne<{ n: number }>("SELECT count(*)::int AS n FROM payments WHERE booking_id = $1", [id]))!.n).toBe(0);
    await createBooking({ ...s, guestEmail: "b@example.com" }, "WEBSITE", false);
    const row = (await queryOne<{ status: string; expiry_notice_due: boolean }>("SELECT status, expiry_notice_due FROM bookings WHERE id = $1", [id]))!;
    expect([row.status, row.expiry_notice_due]).toEqual(["CANCELLED", true]);
  });

  it("a TrxID can only be used once across bookings", async () => {
    const host = await signIn("ADMIN", "host@example.com");
    await setWallets();
    const p = await makeProperty();
    const a = await request(p, "2031-01-01", "2031-01-03", "a@example.com");
    const b = await request(p, "2031-01-10", "2031-01-12", "b@example.com");
    await post(host, a, "approve");
    await post(host, b, "approve");
    const ta = payToken("a@example.com", "Payment needed"), tb = payToken("b@example.com", "Payment needed");
    const body = (t: string) => ({ t, method: "BKASH", senderNumber: "01811222333", trxId: "SAME000001" });
    expect((await pay(await reference(a), body(ta))).status).toBe(200);
    expect((await pay(await reference(b), body(tb))).json().code).toBe("DUPLICATE_TRX_ID");
    expect((await viewPay(await reference(b), ta)).status).toBe(404);
  });

  it("only signed-in staff can act, and only hosts change payment numbers", async () => {
    const host = await signIn("ADMIN", "host@example.com");
    const staff = await signIn("STAFF", "cohost@example.com");
    await setWallets();
    const p = await makeProperty();
    const id = await request(p, "2031-01-21", "2031-01-23", "a@example.com");
    for (const uri of ["/api/admin/inbox", "/api/admin/counts", "/api/admin/payments-to-verify", "/api/admin/checkins"]) {
      expect((await call("GET", uri)).status, uri).toBe(401);
      expect((await call("GET", uri, undefined, "lakeviewstay_guest=abc")).status, uri).toBe(401);
      expect((await call("GET", uri, undefined, staff)).status, uri).toBe(200);
    }
    expect((await call("POST", `/api/admin/bookings/${id}/approve`, {})).status).toBe(401);
    expect((await post(staff, id, "approve")).status).toBe(200);
    const settings = (await call("GET", "/api/admin/settings", undefined, host)).json();
    settings.bkashNumber = "01999999999";
    expect((await call("PUT", "/api/admin/settings", settings, staff)).status).toBe(403);
    const r = await call("PUT", "/api/admin/settings", settings, host);
    expect(r.status, r.text).toBe(200);
    expect(r.json().bkashNumber).toBe("01999999999");
    settings.upayNumber = "01888888888";
    expect((await call("PUT", "/api/admin/settings", settings, host)).json().upayNumber).toBe("01888888888");
    settings.upayNumber = "not a number";
    expect((await call("PUT", "/api/admin/settings", settings, host)).status).toBe(422);
    settings.upayNumber = "";
    settings.nagadNumber = "not a number";
    expect((await call("PUT", "/api/admin/settings", settings, host)).status).toBe(422);
  });

  it("held dates show as taken to guests and Airbnb until the hold expires", async () => {
    const host = await signIn("ADMIN", "host@example.com");
    await setWallets();
    const p = await makeProperty();
    const { slug, ical_export_token: ical } = (await queryOne<{ slug: string; ical_export_token: string }>("SELECT slug, ical_export_token FROM properties WHERE id = $1", [p]))!;
    const id = await request(p, day(40), day(43), "a@example.com");
    const quote = `/api/properties/${slug}/quote?checkIn=${day(41)}&checkOut=${day(42)}`;
    const avail = `/api/properties/${slug}/availability`;
    const exp = `/api/ical/${ical}.ics`;
    const blocked = (r: Resp) => r.text.includes(day(40));
    const ics = day(40).replaceAll("-", "");
    expect((await call("GET", quote)).json().available).toBe(true);
    expect(blocked(await call("GET", avail))).toBe(false);
    expect((await call("GET", exp)).text).not.toContain(ics);
    expect((await post(host, id, "approve")).status).toBe(200);
    expect((await call("GET", quote)).json().available).toBe(false);
    expect(blocked(await call("GET", avail))).toBe(true);
    expect((await call("GET", exp)).text).toContain(ics);
    await query("UPDATE bookings SET payment_expires_at = now() - interval '1 minute' WHERE id = $1", [id]);
    expect((await call("GET", quote)).json().available).toBe(true);
    expect(blocked(await call("GET", avail))).toBe(false);
    expect((await call("GET", exp)).text).not.toContain(ics);
  });

  it("the quote shows the deposit split", async () => {
    const p = await makeProperty();
    const { slug } = (await queryOne<{ slug: string }>("SELECT slug FROM properties WHERE id = $1", [p]))!;
    let q = (await call("GET", `/api/properties/${slug}/quote?checkIn=${day(30)}&checkOut=${day(37)}`)).json();
    expect([q.depositAmount, q.balanceAmount]).toEqual([7200, 28800]);
    q = (await call("GET", `/api/properties/${slug}/quote?checkIn=${day(30)}&checkOut=${day(32)}`)).json();
    expect([q.depositAmount, q.balanceAmount]).toEqual([11000, 0]);
  });
});

describe("coupons and payment links", () => {
  it("a coupon lowers what the guest pays and is locked once they report payment", async () => {
    await setWallets();
    const host = await signIn("ADMIN", "host@example.com");
    const staff = await signIn("STAFF", "staff@example.com");
    expect((await coupon(staff, { code: "SAVE10", kind: "PERCENT", value: 10 })).status).toBe(403);
    expect((await coupon(host, { code: "SAVE10", kind: "PERCENT", value: 120 })).status).toBe(422);
    const c = await coupon(host, { code: "save10", kind: "percent", value: 10 });
    expect(c.status, c.text).toBe(200);
    expect(c.json().code).toBe("SAVE10");
    expect((await coupon(host, { code: "SAVE10", kind: "AMOUNT", value: 5 })).json().code).toBe("CODE_TAKEN");
    const p = await makeProperty();
    const id = await request(p, "2030-08-01", "2030-08-04", "guest@example.com");
    const r = await reference(id);
    const a = await post(host, id, "approve");
    expect(a.status, a.text).toBe(200);
    expect(a.json().status).toBe("AWAITING_PAYMENT");
    const t = tokenOf(a.json().payLink);
    const before = (await viewPay(r, t)).json();
    const total = before.totalAmount;
    expect(before.originalAmount).toBe(total);
    const bad = await apply(r, t, "NOPE1");
    expect([bad.status, bad.json().code]).toEqual([422, "COUPON_INVALID"]);
    const ok = await apply(r, t, " save 10 ");
    expect(ok.status, ok.text).toBe(200);
    const j = ok.json();
    const disc = Math.floor(total / 10);
    expect([j.discountAmount, j.totalAmount, j.depositAmount, j.originalAmount, j.couponCode]).toEqual([disc, total - disc, total - disc, total, "SAVE10"]);
    expect((await apply(r, t, null)).json().totalAmount).toBe(total);
    await apply(r, t, "SAVE10");
    const paid = await pay(r, { t, method: "BKASH", senderNumber: "01811222333", trxId: "CPN12345" });
    expect(paid.status, paid.text).toBe(200);
    expect((await queryOne<{ amount: number }>("SELECT amount FROM payments WHERE booking_id = $1", [id]))!.amount).toBe(total - disc);
    expect((await apply(r, t, null)).json().code).toBe("ALREADY_HANDLED");
    expect((await call("GET", "/api/admin/coupons", undefined, staff)).json()[0].uses).toBe(1);
    const v = (await post(host, id, "verify-payment")).json();
    expect([v.status, v.paymentStatus, v.couponCode]).toEqual(["CONFIRMED", "PAID", "SAVE10"]);
  });

  it("coupon limits, expiry and long-stay deposits", async () => {
    await setWallets();
    const host = await signIn("ADMIN", "host@example.com");
    const past = new Date(Date.now() - 3600_000).toISOString();
    await coupon(host, { code: "OLD", kind: "AMOUNT", value: 100, expiresAt: past });
    expect((await coupon(host, { code: "PAUSED", kind: "AMOUNT", value: 100, active: false })).status).toBe(200);
    await coupon(host, { code: "ONCE", kind: "AMOUNT", value: 1000, maxUses: 1 });
    await coupon(host, { code: "FREE", kind: "PERCENT", value: 100 });
    const p = await makeProperty();
    const a = await request(p, "2030-08-01", "2030-08-03", "a@example.com");
    const b = await request(p, "2030-09-01", "2030-09-09", "b@example.com"); // 8 nights: 20% deposit
    const ta = tokenOf((await post(host, a, "approve")).json().payLink);
    const tb = tokenOf((await post(host, b, "approve")).json().payLink);
    const [ra, rb] = [await reference(a), await reference(b)];
    expect((await apply(ra, ta, "OLD")).json().message).toContain("expired");
    expect((await apply(ra, ta, "PAUSED")).json().message).toContain("not valid");
    expect((await apply(ra, ta, "ONCE")).status).toBe(200);
    expect((await apply(rb, tb, "ONCE")).json().message).toContain("used up");
    await query("UPDATE bookings SET status = 'CANCELLED' WHERE id = $1", [a]);
    let j = (await apply(rb, tb, "ONCE")).json();
    const total = j.totalAmount;
    expect(j.discountAmount).toBe(1000);
    expect(j.depositAmount).toBe(Math.floor((total * 20 + 99) / 100));
    expect(j.depositAmount + j.balanceAmount).toBe(total);
    j = (await apply(rb, tb, "FREE")).json();
    expect([j.totalAmount, j.discountAmount]).toEqual([1, total + 1000 - 1]);
  });

  it("hosts can issue a new payment link and upload a bKash QR", async () => {
    await setWallets();
    const host = await signIn("ADMIN", "host@example.com");
    const staff = await signIn("STAFF", "staff@example.com");
    const p = await makeProperty();
    const id = await request(p, "2030-08-01", "2030-08-03", "g@example.com");
    const r = await reference(id);
    expect((await post(staff, id, "pay-link")).json().code).toBe("ALREADY_HANDLED");
    const old = tokenOf((await post(host, id, "approve")).json().payLink);
    const fresh = tokenOf((await post(staff, id, "pay-link")).json().payLink);
    expect((await viewPay(r, old)).status).toBe(404);
    expect((await viewPay(r, fresh)).status).toBe(200);
    const jpeg = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46]).toString("base64")}`;
    const put = (c: string, image: unknown) => call("PUT", "/api/admin/settings/bkash-qr", { image }, c);
    expect((await put(staff, jpeg)).status).toBe(403);
    expect((await put(host, "data:image/png;base64,aGVsbG8=")).status).toBe(422);
    const s = await put(host, jpeg);
    expect(s.status, s.text).toBe(200);
    expect(s.json().bkashQr).toBe(jpeg);
    expect((await viewPay(r, fresh)).json().bkashQr).toBe(jpeg);
    expect((await put(host, null)).json().bkashQr).toBeNull();
  });
});
