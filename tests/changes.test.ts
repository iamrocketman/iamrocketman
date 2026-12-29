import { describe, expect, it } from "vitest";
import { query, queryOne } from "@/server/db";
import { tick } from "@/server/reminders";
import { refundPercent } from "@/lib/policy";
import { findConflicts } from "@/server/booking/availability";
import { makeProperty } from "./helpers";
import { call, freshDatabasePerTest, outbox, signIn, tokenFromEmail } from "./http";

// Guest self-service: cancel under the refund policy, change dates, refunds.

freshDatabasePerTest();

const EMAIL = "guest@example.com";

async function guestCookie() {
  await call("POST", "/api/account/signup", { name: "Guest Person", email: EMAIL, phone: "01712345678", password: "a-good-password" });
  return (await call("POST", "/api/account/verify", { token: tokenFromEmail(EMAIL, "Confirm"), password: "a-good-password" })).cookie();
}

/** A confirmed, fully paid booking whose check-in is `days` days from now (property check-in 13:00 Dhaka). */
async function paidBooking(p: string, ref: string, days: number, nights = 2) {
  const b = (await queryOne<{ id: string }>(
    `INSERT INTO bookings (reference, property_id, check_in, check_out, nights, guests, guest_name, guest_email, guest_phone,
                           nightly_rate, subtotal, cleaning_fee, total_amount, deposit_amount, balance_amount, status, confirmed_at)
     VALUES ($1, $2, (now() AT TIME ZONE 'Asia/Dhaka')::date + $3::int, (now() AT TIME ZONE 'Asia/Dhaka')::date + $3::int + $4::int, $4, 2,
             'Guest Person', $5, '+8801700000000', 5000, 5000 * $4, 0, 5000 * $4, 5000 * $4, 0, 'CONFIRMED', now()) RETURNING id`,
    [ref, p, days, nights, EMAIL]))!;
  await query(`INSERT INTO payments (booking_id, amount, method, status, kind, review, verified_at) VALUES ($1, 5000 * $2, 'BKASH', 'PAID', 'DEPOSIT', 'VERIFIED', now())`, [b.id, nights]);
  return b.id;
}

describe("refund policy", () => {
  it("100% a week out, 80% from 3 days, 60% from 1 day, locked inside 24 hours", () => {
    expect([refundPercent(200), refundPercent(168), refundPercent(100), refundPercent(72), refundPercent(48), refundPercent(24), refundPercent(23.9), refundPercent(-5)])
      .toEqual([100, 100, 80, 80, 60, 60, null, null]);
  });
});

describe("guest cancels", () => {
  it("gets the refund for their tier, the dates free up and the host sees the refund due", async () => {
    const cookie = await guestCookie();
    const host = await signIn("ADMIN", "host@example.com");
    const p = await makeProperty({ nightlyPrice: 5000, cleaningFee: 0 });
    const id = await paidBooking(p, "LS-CANCEL1", 5); // 5 days out: 80%
    let r = await call("GET", "/api/account/bookings/LS-CANCEL1", undefined, cookie, null);
    expect([r.json().selfService.canCancel, r.json().selfService.cancelPercent, r.json().selfService.refundIfCancelled, r.json().selfService.canChange])
      .toEqual([true, 80, 8000, false]); // changes only until 7 days before
    r = await call("POST", "/api/account/bookings/LS-CANCEL1/cancel", undefined, cookie);
    expect([r.status, r.json().status, r.json().refundDue]).toEqual([200, "CANCELLED", 8000]);
    expect(outbox.emails.some((m) => m.to === EMAIL && m.subject.startsWith("Booking cancelled") && m.text.includes("80%"))).toBe(true);
    // host: refund due, then sent
    const d = (await call("GET", `/api/admin/bookings/${id}`, undefined, host)).json();
    expect([d.booking.refundDue, d.booking.refundSentAt]).toEqual([8000, null]);
    r = await call("POST", `/api/admin/bookings/${id}/refund-sent`, { method: "BKASH", note: "TrxID ABC123" }, host);
    expect(r.status, r.text).toBe(200);
    expect((await call("POST", `/api/admin/bookings/${id}/refund-sent`, { method: "BKASH" }, host)).status).toBe(409);
    expect(outbox.emails.some((m) => m.to === EMAIL && m.subject.startsWith("Refund sent"))).toBe(true);
    const pays = (await query<{ amount: number; kind: string }>("SELECT amount, kind FROM payments WHERE booking_id = $1 ORDER BY created_at", [id])).map((x) => [x.kind, x.amount]);
    expect(pays).toEqual([["DEPOSIT", 10000], ["REFUND", -8000]]);
  });

  it("a week out gets 100%; within 24 hours it is locked", async () => {
    const cookie = await guestCookie();
    const p = await makeProperty({ nightlyPrice: 5000, cleaningFee: 0 });
    await paidBooking(p, "LS-FULL1", 10);
    expect((await call("POST", "/api/account/bookings/LS-FULL1/cancel", undefined, cookie)).json().refundDue).toBe(10000);
    const p2 = await makeProperty({ nightlyPrice: 5000, cleaningFee: 0 });
    await paidBooking(p2, "LS-LOCK1", 0); // check-in today
    await query("UPDATE properties SET check_in_time = to_char((now() AT TIME ZONE 'Asia/Dhaka') + interval '5 hours', 'HH24:MI') WHERE id = $1", [p2]);
    const r = await call("POST", "/api/account/bookings/LS-LOCK1/cancel", undefined, cookie);
    expect([r.status, r.json().code]).toEqual([409, "LOCKED"]);
    expect((await call("GET", "/api/account/bookings/LS-LOCK1", undefined, cookie, null)).json().selfService.locked).toBe(true);
  });

  it("only the booking's owner can cancel it", async () => {
    await guestCookie();
    const p = await makeProperty({ nightlyPrice: 5000, cleaningFee: 0 });
    await paidBooking(p, "LS-OTHER1", 10);
    await query("UPDATE bookings SET guest_email = 'someone@else.com' WHERE reference = 'LS-OTHER1'");
    const cookie = (await call("POST", "/api/account/login", { email: EMAIL, password: "a-good-password" })).cookie();
    expect((await call("POST", "/api/account/bookings/LS-OTHER1/cancel", undefined, cookie)).status).toBe(404);
  });
});

describe("guest changes dates", () => {
  it("cheaper dates apply at once with a refund; taken dates are refused", async () => {
    const cookie = await guestCookie();
    const p = await makeProperty({ nightlyPrice: 5000, cleaningFee: 0 });
    const id = await paidBooking(p, "LS-MOVE1", 20, 3);
    const b = (await queryOne<{ ci: string }>("SELECT check_in::text AS ci FROM bookings WHERE id = $1", [id]))!;
    const plus = (d: number) => (queryOne<{ d: string }>("SELECT ($1::date + $2::int)::text AS d", [b.ci, d]).then((r) => r!.d));
    // another confirmed booking right after
    await paidBooking(p, "LS-BLOCKER", 30, 2);
    const taken = await call("POST", "/api/account/bookings/LS-MOVE1/change", { checkIn: await plus(9), checkOut: await plus(11), preview: true }, cookie);
    expect([taken.status, taken.json().code]).toEqual([409, "DATES_UNAVAILABLE"]);
    const preview = await call("POST", "/api/account/bookings/LS-MOVE1/change", { checkIn: await plus(2), checkOut: await plus(4), preview: true }, cookie);
    expect([preview.status, preview.json().plan.difference, preview.json().plan.refund]).toEqual([200, -5000, 5000]);
    // Another visitor is filling in the form for those nights: the guest has to wait.
    await query("INSERT INTO date_holds (property_id, check_in, check_out, key_hash, expires_at) VALUES ($1, $2, $3, 'someone', now() + interval '5 minutes')", [p, await plus(3), await plus(5)]);
    const held = await call("POST", "/api/account/bookings/LS-MOVE1/change", { checkIn: await plus(2), checkOut: await plus(4) }, cookie);
    expect([held.status, held.json().code]).toEqual([409, "DATES_HELD"]);
    await query("DELETE FROM date_holds");
    const r = await call("POST", "/api/account/bookings/LS-MOVE1/change", { checkIn: await plus(2), checkOut: await plus(4) }, cookie);
    expect([r.status, r.json().checkIn, r.json().nights, r.json().totalAmount, r.json().refundDue]).toEqual([200, await plus(2), 2, 10000, 5000]);
    expect(outbox.emails.some((m) => m.to === EMAIL && m.subject.startsWith("New dates confirmed"))).toBe(true);
  });

  it("dearer dates are held until the guest pays and the host approves; unpaid holds expire", async () => {
    const cookie = await guestCookie();
    const host = await signIn("ADMIN", "host@example.com");
    const p = await makeProperty({ nightlyPrice: 5000, cleaningFee: 0 });
    const id = await paidBooking(p, "LS-LONGER", 20, 2);
    const ci = (await queryOne<{ ci: string }>("SELECT check_in::text AS ci FROM bookings WHERE id = $1", [id]))!.ci;
    const plus = async (d: number) => (await queryOne<{ d: string }>("SELECT ($1::date + $2::int)::text AS d", [ci, d]))!.d;
    let r = await call("POST", "/api/account/bookings/LS-LONGER/change", { checkIn: ci, checkOut: await plus(4) }, cookie);
    expect([r.status, r.json().selfService.change.status, r.json().selfService.change.difference, r.json().checkOut]).toEqual([200, "AWAITING_PAYMENT", 10000, await plus(2)]);
    // the held nights are not bookable by anyone else
    const held = await findConflicts(p, await plus(2), await plus(3), null);
    expect(held.map((c) => c.label)).toEqual(["Date change held for LS-LONGER"]);
    r = await call("POST", "/api/account/bookings/LS-LONGER/change/pay", { method: "BKASH", senderNumber: "01712345678", trxId: "CHG12345" }, cookie);
    expect([r.status, r.json().selfService.change.status]).toEqual([200, "PAYMENT_SUBMITTED"]);
    const d = (await call("GET", `/api/admin/bookings/${id}`, undefined, host)).json();
    expect(d.change.trxId).toBe("CHG12345");
    r = await call("POST", `/api/admin/bookings/${id}/change-approve`, {}, host);
    expect([r.status, r.json().checkOut, r.json().totalAmount, r.json().paymentStatus]).toEqual([200, await plus(4), 20000, "PAID"]);
    // a second, dearer change that is never paid: the hold expires
    r = await call("POST", "/api/account/bookings/LS-LONGER/change", { checkIn: ci, checkOut: await plus(5) }, cookie);
    expect(r.json().selfService.change.status).toBe("AWAITING_PAYMENT");
    await query("UPDATE booking_changes SET expires_at = now() - interval '1 minute' WHERE status = 'AWAITING_PAYMENT'");
    await tick();
    r = await call("GET", "/api/account/bookings/LS-LONGER", undefined, cookie, null);
    expect([r.json().selfService.change, r.json().checkOut]).toEqual([null, await plus(4)]);
  });
});
