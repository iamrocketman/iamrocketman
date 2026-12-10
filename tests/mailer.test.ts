import { describe, expect, it } from "vitest";
import { senderFor } from "@/server/notify/mailer";

describe("senderFor", () => {
  const from = "Lakeview Stay <hello@lakeviewstay.space>";
  it("uses a purpose-specific address per kind of email", () => {
    expect(senderFor(from, "booking_requested", {})).toBe("Lakeview Stay <booking@lakeviewstay.space>");
    expect(senderFor(from, "booking_confirmed", {})).toBe("Lakeview Stay <confirmation@lakeviewstay.space>");
    expect(senderFor(from, "payment_requested", {})).toBe("Lakeview Stay <pay@lakeviewstay.space>");
    expect(senderFor(from, "payment_submitted", {})).toBe("Lakeview Stay <admin@lakeviewstay.space>");
  });
  it("falls back to EMAIL_FROM for other emails and bare addresses", () => {
    expect(senderFor(from, null, {})).toBe(from);
    expect(senderFor(from, "something_new", {})).toBe(from);
    expect(senderFor("hello@lakeviewstay.space", "alert", {})).toBe("admin@lakeviewstay.space");
  });
  it("lets EMAIL_FROM_* override one group", () => {
    expect(senderFor(from, "review_request", { review: "reviews@lakeviewstay.space" })).toBe("Lakeview Stay <reviews@lakeviewstay.space>");
    expect(senderFor(from, "review_request", { review: "Lakeview Reviews <r@x.com>" })).toBe("Lakeview Reviews <r@x.com>");
    expect(senderFor(from, "review_request", {})).toBe("Lakeview Stay <review@lakeviewstay.space>");
  });
});
