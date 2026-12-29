import { describe, expect, it } from "vitest";
import { senderFor } from "@/server/notify/mailer";

describe("senderFor", () => {
  const from = "Lakeview Stay <hello@lakeviewstay.space>";
  it("sends guest booking emails from booking@ and host notices from admin@", () => {
    for (const k of [
      "booking_requested", "booking_confirmed", "payment_requested", "review_request", "check_in", "check_out",
      "guest_cancelled", "date_changed", "change_awaiting_payment", "change_rejected", "refund_sent",
    ])
      expect(senderFor(from, k, {}), k).toBe("Lakeview Stay <booking@lakeviewstay.space>");
    for (const k of [
      "payment_submitted", "new_request", "review_submitted", "alert",
      "guest_cancelled_host", "date_changed_host", "change_payment_submitted", "payment_verified",
    ])
      expect(senderFor(from, k, {}), k).toBe("Lakeview Stay <admin@lakeviewstay.space>");
  });
  it("falls back to EMAIL_FROM for other emails and bare addresses", () => {
    expect(senderFor(from, null, {})).toBe(from);
    expect(senderFor(from, "something_new", {})).toBe(from);
    expect(senderFor("hello@lakeviewstay.space", "alert", {})).toBe("admin@lakeviewstay.space");
  });
  it("lets EMAIL_FROM_BOOKING / EMAIL_FROM_ADMIN override a group", () => {
    expect(senderFor(from, "booking_confirmed", { booking: "stay@lakeviewstay.space" })).toBe("Lakeview Stay <stay@lakeviewstay.space>");
    expect(senderFor(from, "alert", { admin: "Lakeview Host <host@x.com>" })).toBe("Lakeview Host <host@x.com>");
  });
});
