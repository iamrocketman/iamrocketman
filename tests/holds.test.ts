import { describe, expect, it } from "vitest";
import { query, queryOne } from "@/server/db";
import { createBooking } from "@/server/booking/service";
import { publicDates } from "@/server/booking/availability";
import { holdDates } from "@/server/booking/holds";
import * as flow from "@/server/booking/flow";
import { addExternalEvent, code, makeProperty, stay, withGuestDetails } from "./helpers";
import { call, freshDatabasePerTest } from "./http";

// Dates kept for 5 minutes while a visitor fills in the booking form.

const A = "a".repeat(48), B = "b".repeat(48);
const timeUp = () => query("UPDATE date_holds SET expires_at = now() - interval '1 second'");
const heldNow = async (p: string) => (await publicDates(p, "2030-01-01", "2030-12-31")).holds;
const slugOf = async (p: string) => (await queryOne<{ slug: string }>("SELECT slug FROM properties WHERE id = $1", [p]))!.slug;
const body = (p: string, checkIn: string, checkOut: string, holdKey: string | null) =>
  withGuestDetails({ propertyId: p, checkIn, checkOut, guests: 2, guestName: "Rahim Uddin", guestEmail: "rahim@example.com", guestPhone: "+8801712345678", holdKey });

describe("date holds", () => {
  freshDatabasePerTest();

  it("keeps dates from other visitors for 5 minutes, then frees them", async () => {
    const p = await makeProperty();
    const r = await call("POST", "/api/holds", { propertyId: p, checkIn: "2030-02-01", checkOut: "2030-02-04", key: A });
    expect(r.status, r.text).toBe(200);
    expect(r.json().secondsLeft).toBe(300);
    const other = await call("POST", "/api/holds", { propertyId: p, checkIn: "2030-02-03", checkOut: "2030-02-05", key: B });
    expect([other.status, other.json().code]).toEqual([409, "DATES_HELD"]);
    for (const key of [B, null]) {
      const req = await call("POST", "/api/bookings", body(p, "2030-02-01", "2030-02-04", key));
      expect([req.status, req.json().code]).toEqual([409, "DATES_HELD"]);
    }
    expect((await holdDates(p, "2030-02-04", "2030-02-06", B)).secondsLeft).toBe(300); // starts on the check-out day
    await timeUp();
    expect((await holdDates(p, "2030-02-01", "2030-02-04", B)).secondsLeft).toBe(300);
    expect(await code(holdDates(p, "2030-02-01", "2030-02-04", A))).toBe("DATES_HELD");
  });

  it("the visitor's own request goes through and gives the hold back", async () => {
    const p = await makeProperty();
    await holdDates(p, "2030-02-01", "2030-02-04", A);
    const r = await call("POST", "/api/bookings", body(p, "2030-02-01", "2030-02-04", A));
    expect(r.status, r.text).toBe(201);
    expect(await heldNow(p)).toEqual([]);
  });

  it("a request without a hold still works when nobody else holds the dates", async () => {
    const p = await makeProperty();
    await holdDates(p, "2030-02-01", "2030-02-04", A);
    await timeUp();
    expect((await call("POST", "/api/bookings", body(p, "2030-02-01", "2030-02-04", A))).status).toBe(201);
  });

  it("the same dates keep the time left; new dates replace the old ones", async () => {
    const p = await makeProperty();
    const first = await holdDates(p, "2030-02-01", "2030-02-04", A);
    await query("UPDATE date_holds SET expires_at = now() + interval '90 seconds'");
    const again = await holdDates(p, "2030-02-01", "2030-02-04", A);
    expect(again.id).toBe(first.id);
    expect(again.secondsLeft).toBeLessThanOrEqual(90);
    expect((await holdDates(p, "2030-02-10", "2030-02-12", A)).secondsLeft).toBe(300);
    expect((await heldNow(p)).map((h) => h.start)).toEqual(["2030-02-10"]);
  });

  it("clearing the dates frees them at once, and only the owner's key can", async () => {
    const p = await makeProperty();
    await holdDates(p, "2030-02-01", "2030-02-04", A);
    await call("DELETE", "/api/holds", { key: B });
    expect(await heldNow(p)).toHaveLength(1);
    expect((await call("DELETE", "/api/holds", { key: A })).status).toBe(200);
    expect(await heldNow(p)).toEqual([]);
  });

  it("only one of many visitors choosing the same dates at once gets them", async () => {
    const p = await makeProperty();
    const all = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => holdDates(p, "2030-02-01", "2030-02-04", i.toString(16).repeat(40))));
    expect(all.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("the calendar lists holds until their time, without the key", async () => {
    const p = await makeProperty();
    const url = `/api/properties/${await slugOf(p)}/availability`;
    const h = await holdDates(p, "2030-02-01", "2030-02-04", A);
    const r = await call("GET", url);
    expect(r.json().unavailable).toEqual([]);
    expect(r.json().holds).toEqual([{ id: h.id, start: "2030-02-01", end: "2030-02-04", until: expect.any(String) }]);
    expect(r.text).not.toContain(A);
    await timeUp();
    expect((await call("GET", url)).json().holds).toEqual([]);
  });

  it("never blocks the host, and booked dates cannot be held", async () => {
    const p = await makeProperty();
    const waiting = await createBooking(stay(p, "2030-02-01", "2030-02-04"), "WEBSITE", false);
    await holdDates(p, "2030-02-01", "2030-02-04", A);
    expect((await flow.approve(waiting.id)).booking.status).toBe("AWAITING_PAYMENT");
    expect(await code(holdDates(p, "2030-02-02", "2030-02-05", B))).toBe("DATES_UNAVAILABLE");
    await holdDates(p, "2030-02-10", "2030-02-12", B);
    expect((await createBooking(stay(p, "2030-02-10", "2030-02-12"), "ADMIN", true)).status).toBe("CONFIRMED");
    await addExternalEvent(p, "2030-03-01", "2030-03-05");
    expect(await code(holdDates(p, "2030-03-04", "2030-03-06", A))).toBe("DATES_UNAVAILABLE");
  });

  it("checks what it is sent", async () => {
    const p = await makeProperty({ minNights: 2 });
    const good = { propertyId: p, checkIn: "2030-02-01", checkOut: "2030-02-04", key: A };
    expect((await call("POST", "/api/holds", { ...good, key: "short" })).status).toBe(400);
    expect((await call("POST", "/api/holds", { ...good, checkOut: "2030-02-02" })).json().code).toBe("RULE_VIOLATION");
    expect((await call("POST", "/api/holds", { ...good, checkIn: "2030-01-01" })).json().code).toBe("RULE_VIOLATION");
    expect((await call("POST", "/api/holds", good, null, "https://evil.example")).status).toBe(403);
    await query("UPDATE properties SET status = 'INACTIVE' WHERE id = $1", [p]).catch(() => query("UPDATE properties SET nightly_price = 0 WHERE id = $1", [p]));
    expect((await call("POST", "/api/holds", good)).status).toBe(404);
  });
});
