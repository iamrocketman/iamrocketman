import { afterEach, describe, expect, it, vi } from "vitest";
import { query, queryOne } from "@/server/db";
import { config } from "@/server/env";
import { BOOKING_COLS, type BookingRow } from "@/server/booking/model";
import { createBooking } from "@/server/booking/service";
import { raiseAlert } from "@/server/notify/alerts";
import { branded, brandedRef, render } from "@/server/notify/branded";
import { deliverEmail } from "@/server/notify/mailer";
import * as notify from "@/server/notify/templates";
import { TEMPLATES } from "../emails/templates.mjs";
import { makeProperty, stay } from "./helpers";
import { freshDatabasePerTest, outbox } from "./http";

// The branded Resend templates (emails/) behind every email the site sends.

describe("branded emails", () => {
  freshDatabasePerTest();

  it("every email the site sends fills its template completely", async () => {
    await query("UPDATE site_settings SET notification_email = 'host@example.com', email = 'hello@example.com', bkash_number = '01711111111', nagad_number = '01722222222', payment_instructions = 'Use your name as the reference.'");
    const p = await makeProperty();
    const { id } = await createBooking({ ...stay(p, "2030-02-01", "2030-02-10"), guestName: "Rahim Uddin", guestEmail: "rahim@example.com" }, "WEBSITE", false);
    await query("UPDATE bookings SET payment_expires_at = now() + interval '6 hours' WHERE id = $1", [id]);
    const b = (await queryOne<BookingRow>(`SELECT ${BOOKING_COLS} FROM bookings WHERE id = $1`, [id]))!;
    const ch = { id, checkIn: "2030-03-01", checkOut: "2030-03-04", oldCheckIn: "2030-02-01", oldCheckOut: "2030-02-10", difference: 5000, expiresAt: new Date() };
    const seen = new Set<string>();
    const send = async (f: () => Promise<unknown>, n: number) => {
      outbox.emails.length = 0;
      await f();
      expect(outbox.emails, f.toString()).toHaveLength(n);
      for (const m of outbox.emails) {
        expect(`${m.subject}\n${m.text}`, m.subject).not.toMatch(/\{\{\{|undefined|null|—|NaN|&amp;/);
        seen.add(m.subject);
      }
      return outbox.emails;
    };
    await send(() => notify.bookingRequested(b), 2);
    const pay = (await send(() => notify.paymentRequested(b, "secret-token"), 1))[0].text;
    expect(pay).toContain("bKash 01711111111 or Nagad 01722222222 (use Send Money). Use your name as the reference.");
    expect(pay).toContain("(you pay a 20% deposit now)");
    expect(pay).toContain(`/pay/${b.reference}?t=secret-token`);
    await send(() => notify.bookingRejected(b), 1);
    await send(() => notify.paymentSubmitted(b, "NAGAD", "01700000000", "TRX123"), 2);
    await send(() => notify.paymentRejected(b, "secret-token"), 1);
    await send(() => notify.bookingExpired(b), 1);
    await send(() => notify.requestExpired(b), 1);
    expect((await send(() => notify.paymentReminder(b), 1))[0].text).not.toContain("/pay/");
    await send(() => notify.bookingConfirmed(b), 1);
    await send(() => notify.bookingCancelled({ ...b, cancel_reason: "Water repairs" }), 1);
    await send(() => notify.bookingWithdrawn(b), 2);
    expect((await send(() => notify.checkInDetails(b), 1))[0].text).toContain("Dear Rahim,");
    await send(() => notify.checkOutReminder(b), 1);
    await send(() => notify.reviewRequested(b, "secret-token"), 1);
    await send(() => notify.reviewSubmitted(id, b.reference, "Test", "Rahim", 5), 1);
    await send(() => notify.guestCancelled(b, 4000, 80), 2);
    await send(() => notify.dateChanged(b, ch, { newTotal: 20000, refund: 0, payNow: 0, nights: 3 }), 2);
    await send(() => notify.changeAwaitingPayment(b, ch), 1);
    await send(() => notify.changePaymentSubmitted(b, { ...ch, method: "BKASH", trxId: "TRX9", senderNumber: "01700000000" }), 1);
    await send(() => notify.changeRejected(b, ch), 1);
    await send(() => notify.refundSentEmail({ ...b, refund_note: "Sent today" }, 4000, "BKASH"), 1);
    await send(() => notify.paidBySms(b), 1);
    // Account emails never repeat the name typed at sign-up.
    expect((await send(() => notify.guestVerifyEmail("x@example.com", "Visit evil.example", "t"), 1))[0].text).not.toContain("evil");
    await send(() => notify.guestResetEmail("x@example.com", "X", "t"), 1);
    await send(() => notify.guestAlreadyRegistered("x@example.com"), 1);
    await send(() => notify.guestPhoneInUse("x@example.com"), 1);
    await send(() => notify.guestWelcome("x@example.com"), 1);
    await send(() => raiseAlert({ kind: "REQUEST_EXPIRED", title: "T", message: "M", bookingId: null, key: "k" }), 1);
    expect(seen.size).toBeGreaterThan(24);
  });

  it("escapes what a guest typed, keeps line breaks and stays within Resend's limit", () => {
    const m = render("lakeview-host-notice", { SUBJECT: 'A & "B"\nC', TITLE: "T", DETAILS: "<script>x</script>\nline 2", ACTION_LINK: "https://x.test/?a=1&b=2" })!;
    expect(m.variables.DETAILS).toBe("&lt;script&gt;x&lt;/script&gt;<br>line 2");
    expect(m.html).not.toContain("<script>x");
    expect([m.subject, m.plainSubject]).toEqual(['A & "B" C', false]);
    expect(m.text).toContain("https://x.test/?a=1&b=2");
    const long = render("lakeview-host-notice", { SUBJECT: "s", TITLE: "T", DETAILS: "<&\n".repeat(1500), ACTION_LINK: "x" })!;
    expect(long.variables.DETAILS.length).toBeLessThanOrEqual(2000);
    expect(long.variables.DETAILS).toMatch(/…$/);
  });

  it("names and aliases fit Resend, and guests' emails say who they are from", () => {
    expect(new Set(TEMPLATES.map((t) => t.alias)).size).toBe(TEMPLATES.length);
    for (const t of TEMPLATES) {
      expect(t.name.length, t.name).toBeLessThanOrEqual(50);
      expect(t.from).toMatch(/^Lakeview Stay <(booking|hello|admin)@lakeviewstay\.space>$/);
    }
  });
});

describe("sending through Resend", () => {
  const capture = globalThis.__lakeviewCapture;
  const was = { ...config };
  afterEach(() => {
    globalThis.__lakeviewCapture = capture;
    Object.assign(config, was);
    vi.unstubAllGlobals();
  });
  const m = () => branded("lakeview-welcome", {});
  function resend(...statuses: number[]) {
    globalThis.__lakeviewCapture = undefined;
    Object.assign(config, { resendApiKey: "test-key", emailFrom: "Lakeview Stay <hello@lakeviewstay.space>" });
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", async (_: string, init: { body: string }) => {
      bodies.push(JSON.parse(init.body));
      return new Response("{}", { status: statuses.shift() });
    });
    return bodies;
  }

  it("names the template and its values, with the right sender", async () => {
    const bodies = resend(200);
    const c = branded("lakeview-refund-sent", { PROPERTY_NAME: "Test", REFERENCE: "LS-1", REFUND_AMOUNT: "৳100", METHOD: "bKash" });
    expect(brandedRef(c.html)?.template).toBe("lakeview-refund-sent");
    expect(await deliverEmail("g@example.com", c.subject, c.html, c.text, "hello@example.com", "refund_sent")).toEqual({ kind: "sent" });
    expect(bodies).toEqual([{
      from: "Lakeview Stay <booking@lakeviewstay.space>", to: ["g@example.com"], reply_to: "hello@example.com",
      template: { id: "lakeview-refund-sent", variables: { PROPERTY_NAME: "Test", REFERENCE: "LS-1", REFUND_AMOUNT: "৳100", METHOD: "bKash" } },
    }]);
  });

  it("sends our own copy when Resend refuses the template", async () => {
    const bodies = resend(422, 200);
    expect(await deliverEmail("g@example.com", m().subject, m().html, m().text, null)).toEqual({ kind: "sent" });
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toMatchObject({ subject: "Welcome to Lakeview Stay" });
    expect(bodies[1].html).toContain("Your account is ready");
    expect(bodies[1].template).toBeUndefined();
  });

  it("leaves a busy or failing Resend to the normal retries", async () => {
    for (const status of [429, 500]) {
      const bodies = resend(status);
      expect(await deliverEmail("g@example.com", m().subject, m().html, m().text, null)).toMatchObject({ kind: "failed" });
      expect(bodies).toHaveLength(1);
    }
  });
});
