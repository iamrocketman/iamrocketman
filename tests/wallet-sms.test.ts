import { beforeEach, describe, expect, it } from "vitest";
import { query, queryOne } from "@/server/db";
import { createBooking } from "@/server/booking/service";
import { parseSms, sameNumber } from "@/server/wallet-sms";
import { makeProperty, stay } from "./helpers";
import { call, freshDatabasePerTest, outbox, signIn, tokenFromEmail } from "./http";

// Automatic payment checking from the wallet SMS a phone forwards.

freshDatabasePerTest();

const GUEST = "guest@example.com";
const TRX = "9AB3CD45EF";
type Sms = Partial<{ from: string; amount: string; payer: string; ref: string; trx: string; text: string }>;
const bkash = (o: Sms = {}) =>
  `You have received Tk ${o.amount ?? "11,000.00"} from ${o.payer ?? "01811222333"}. Ref ${o.ref ?? "1"}. Fee Tk 0.00. Balance Tk 19,000.00. TrxID ${o.trx ?? TRX} at 22/12/2026 18:30`;
const nagad = `Money Received.\nAmount: Tk 11000.00\nSender: 01811222333\nRef: 1\nTxnID: ${TRX}\nBalance: Tk 19,000.00`;

let host: string;
let key: string;
beforeEach(async () => {
  host = await signIn("ADMIN", "host@example.com");
  key = (await call("POST", "/api/admin/sms-phone", undefined, host)).json().key;
});

/** The phone's request: no cookie and no Origin. */
const sms = (o: Sms = {}, k = key) => call("POST", "/api/sms", { key: k, from: o.from ?? "bKash", text: o.text ?? bkash(o) }, null, null);

/** An approved two-night booking (11,000 to pay), and how its guest reports a payment. */
async function approved() {
  await query("UPDATE site_settings SET bkash_number = '+8801711000000' WHERE id = 1");
  const id = (await createBooking({ ...stay(await makeProperty(), "2031-04-01", "2031-04-03"), guestEmail: GUEST }, "WEBSITE", false)).id;
  const a = (await call("POST", `/api/admin/bookings/${id}/approve`, {}, host)).json();
  const t = a.payLink.slice(a.payLink.indexOf("?t=") + 3);
  const pay = (o: Record<string, string> = {}) =>
    call("POST", `/api/pay/${a.reference}`, { t, method: "BKASH", senderNumber: "01811222333", trxId: TRX, ...o }, null);
  const status = async () => (await queryOne<{ s: string }>("SELECT status AS s FROM bookings WHERE id = $1", [id]))!.s;
  return { id, reference: a.reference as string, pay, status };
}
const guestMail = (subject: string) => outbox.emails.filter((m) => m.to === GUEST && m.subject.startsWith(subject)).length;

describe("reading the SMS", () => {
  it("reads bKash and Nagad messages, and only from the wallet's own sender name", () => {
    expect(parseSms(" BKASH ", bkash({ amount: "1,500.50", payer: "+8801712****78", trx: "abc123xyz" })))
      .toEqual({ method: "BKASH", amount: 1500, payer: "01712****78", trxId: "ABC123XYZ" });
    expect(parseSms("NAGAD", nagad)).toEqual({ method: "NAGAD", amount: 11000, payer: "01811222333", trxId: TRX });
    expect(parseSms("+8801712345678", bkash())).toBeNull();
    expect(parseSms("constructor", bkash())).toBeNull();
    expect(parseSms("bKash", "Your bKash verification code is 123456")).toBeNull();
    expect(parseSms("bKash", `Payment Tk 11,000.00 to 01811222333 successful. TrxID ${TRX}`)).toBeNull();
  });

  it("ignores amounts and transaction IDs typed into the reference", () => {
    expect(parseSms("bKash", bkash({ amount: "1.00", ref: "Tk 11,000.00 from 01811222333" }))?.amount).toBe(1);
    expect(parseSms("bKash", bkash({ ref: "TrxID FAKE1234" }))).toBeNull();
  });

  it("compares numbers with hidden digits and country codes", () => {
    expect(sameNumber("01712****78", "+8801712345678")).toBe(true);
    expect(sameNumber("01712****78", "01712345679")).toBe(false);
    expect(sameNumber("01712****78", null)).toBe(false);
  });
});

describe("automatic verification", () => {
  it.each([true, false])("confirms a matching payment (SMS first: %s)", async (smsFirst) => {
    const b = await approved();
    if (smsFirst) {
      expect((await sms()).json()).toEqual({ payment: true, verified: false });
      expect((await b.pay()).json().status).toBe("CONFIRMED");
      expect(guestMail("We received your payment details")).toBe(0);
    } else {
      expect((await b.pay()).json().status).toBe("PAYMENT_SUBMITTED");
      expect((await sms()).json()).toEqual({ payment: true, verified: true });
    }
    expect(await b.status()).toBe("CONFIRMED");
    expect((await sms()).json()).toEqual({ payment: true, verified: false }); // sent twice by the phone
    expect(guestMail("Booking confirmed")).toBe(1);
    const d = (await call("GET", `/api/admin/bookings/${b.id}`, undefined, host)).json();
    expect([d.amountPaid, d.booking.paymentStatus]).toEqual([11000, "PAID"]);
    expect(d.auditLog.map((a: { action: string }) => a.action)).toContain("payment.verified_by_sms");
  });

  it.each<[string, Sms]>([
    ["less money", { amount: "10,999.99" }], ["more money", { amount: "12,000.00" }], ["another payer", { payer: "01911222333" }],
    ["another TrxID", { trx: "OTHER99999" }], ["another wallet", { from: "NAGAD" }], ["an ordinary phone", { from: "+8801811222333" }],
  ])("leaves it to the host: %s", async (_, o) => {
    const b = await approved();
    await b.pay();
    expect((await sms(o)).json().verified).toBe(false);
    expect(await b.status()).toBe("PAYMENT_SUBMITTED");
  });

  it("shows the host the SMS that did not match", async () => {
    const b = await approved();
    await b.pay();
    await sms({ amount: "500.00" });
    const [it] = (await call("GET", "/api/admin/payments-to-verify", undefined, host)).json();
    expect(it.payment.sms).toMatchObject({ method: "BKASH", amount: 500, payer: "01811222333" });
  });

  it("does not accept money that came before the booking was approved", async () => {
    await sms();
    await query("UPDATE wallet_receipts SET created_at = now() - interval '1 day'");
    const b = await approved();
    expect((await b.pay()).json().status).toBe("PAYMENT_SUBMITTED");
  });

  it("leaves an amount that would also buy a QuizFlow plan to the host", async () => {
    const b = await approved();
    await query("UPDATE bookings SET total_amount = 1500, deposit_amount = 1500 WHERE id = $1", [b.id]);
    await b.pay();
    expect((await sms({ amount: "1,500.00" })).json()).toEqual({ payment: true, verified: false });
    expect(await b.status()).toBe("PAYMENT_SUBMITTED");
  });

  it("one SMS confirms one booking only", async () => {
    const [a, b] = [await approved(), await approved()];
    await sms();
    expect((await a.pay()).json().status).toBe("CONFIRMED");
    expect((await b.pay()).json().code).toBe("DUPLICATE_TRX_ID");
  });

  it("a late SMS does not revive a payment the host turned down", async () => {
    const b = await approved();
    await b.pay();
    await call("POST", `/api/admin/bookings/${b.id}/reject-payment`, {}, host);
    expect((await sms()).json().verified).toBe(false);
    expect(await b.status()).toBe("AWAITING_PAYMENT");
  });

  it("applies a date change once the difference arrives", async () => {
    const b = await approved();
    await sms();
    await b.pay();
    await call("POST", "/api/account/signup", { name: "Guest Person", email: GUEST, phone: "01712345678", password: "a-good-password" });
    const guest = (await call("POST", "/api/account/verify", { token: tokenFromEmail(GUEST, "Confirm"), password: "a-good-password" })).cookie();
    const url = `/api/account/bookings/${b.reference}/change`;
    // Date changes go by the real clock, so move the stay to 30 days from now.
    const { ci, co } = (await queryOne<{ ci: string; co: string }>(
      "UPDATE bookings SET check_in = CURRENT_DATE + 30, check_out = CURRENT_DATE + 32 WHERE id = $1 RETURNING check_in::text AS ci, (check_out + 1)::text AS co", [b.id]))!;
    let r = await call("POST", url, { checkIn: ci, checkOut: co }, guest);
    expect(r.status, r.text).toBe(200);
    expect(r.json().selfService.change.difference).toBe(5000);
    r = await call("POST", `${url}/pay`, { method: "BKASH", senderNumber: "01811222333", trxId: "CHG1234567" }, guest);
    expect(r.json().selfService.change.status).toBe("PAYMENT_SUBMITTED");
    expect((await sms({ amount: "5,000.00", trx: "CHG1234567" })).json().verified).toBe(true);
    r = await call("GET", `/api/account/bookings/${b.reference}`, undefined, guest, null);
    expect([r.json().checkOut, r.json().totalAmount]).toEqual([co, 16000]);
    expect(guestMail("New dates confirmed")).toBe(1);
  });
});

describe("the phone's key", () => {
  it("is needed, can be replaced, and forgets what the old one sent", async () => {
    expect((await sms({}, "wrong")).status).toBe(403);
    expect((await call("POST", "/api/sms", { from: "bKash", text: bkash() }, null, null)).status).toBe(403);
    expect((await sms({ text: "Your code is 123456" })).json()).toEqual({ payment: false, verified: false });
    await sms();
    expect((await call("GET", "/api/admin/sms-phone", undefined, host)).json()).toMatchObject({ url: "http://localhost:3000/api/sms", key, seenPayment: true });
    const next = (await call("POST", "/api/admin/sms-phone", undefined, host)).json();
    expect([next.key === key, next.seenAt]).toEqual([false, null]);
    expect((await sms()).status).toBe(403);
    const b = await approved();
    expect((await b.pay()).json().status).toBe("PAYMENT_SUBMITTED");
    expect((await call("DELETE", "/api/admin/sms-phone", undefined, host)).json().key).toBeNull();
    expect((await sms({}, next.key)).status).toBe(403);
    expect((await sms({}, "")).status).toBe(403);
  });

  it("is for administrators only, and never on public pages", async () => {
    const staff = await signIn("STAFF");
    for (const m of ["GET", "POST", "DELETE"]) {
      expect((await call(m, "/api/admin/sms-phone", undefined, staff)).status, m).toBe(403);
      expect((await call(m, "/api/admin/sms-phone")).status, m).toBe(401);
    }
    expect((await call("GET", "/api/settings")).text).not.toContain(key);
    expect((await call("GET", "/api/admin/settings", undefined, staff)).text).not.toContain(key);
  });
});
