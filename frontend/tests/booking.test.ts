import { describe, expect, it } from "vitest";
import { query, queryOne } from "@/server/db";
import { createBooking } from "@/server/booking/service";
import * as flow from "@/server/booking/flow";
import { addExternalEvent, code, makeProperty, stay } from "./helpers";

// Ported from backend/tests/booking.rs: booking integrity against a real Postgres.

describe("booking integrity", () => {
  it("exactly one of 20 concurrent overlapping confirmed bookings wins", async () => {
    const p = await makeProperty();
    const starts = ["2030-02-01", "2030-02-02", "2030-02-03"];
    const results = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => createBooking(stay(p, starts[i % 3], "2030-02-04"), "ADMIN", true)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results) if (r.status === "rejected") expect((r.reason as { code: string }).code).toBe("DATES_UNAVAILABLE");
    const { n } = (await queryOne<{ n: number }>("SELECT count(*)::int AS n FROM bookings WHERE property_id = $1 AND status = 'CONFIRMED'", [p]))!;
    expect(n).toBe(1);
  });

  it("many pending requests but only one approval", async () => {
    const p = await makeProperty();
    const ids: string[] = [];
    for (let i = 0; i < 8; i++) {
      const b = await createBooking(stay(p, "2030-03-10", "2030-03-12"), "WEBSITE", false);
      expect(b.status).toBe("PENDING_APPROVAL");
      ids.push(b.id);
    }
    const results = await Promise.allSettled(ids.map((id) => flow.approve(id)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    // overlapping new request refused…
    expect(await code(createBooking(stay(p, "2030-03-11", "2030-03-13"), "WEBSITE", false))).toBe("DATES_UNAVAILABLE");
    // …back-to-back starting on checkout day is fine
    expect((await createBooking(stay(p, "2030-03-12", "2030-03-14"), "WEBSITE", false)).status).toBe("PENDING_APPROVAL");
  });

  it("cancelling frees dates", async () => {
    const p = await makeProperty();
    const b = await createBooking(stay(p, "2030-04-01", "2030-04-03"), "ADMIN", true);
    await flow.cancel(b.id, "test");
    expect((await createBooking(stay(p, "2030-04-01", "2030-04-03"), "ADMIN", true)).status).toBe("CONFIRMED");
    expect(await code(flow.cancel(b.id, null))).toBe("ALREADY_HANDLED");
  });

  it("blocks and external events prevent requests and confirmation", async () => {
    const p = await makeProperty();
    await query("INSERT INTO blocked_dates (property_id, start_date, end_date) VALUES ($1, '2030-05-05', '2030-05-07')", [p]);
    expect(await code(createBooking(stay(p, "2030-05-06", "2030-05-08"), "WEBSITE", false))).toBe("DATES_UNAVAILABLE");
    const req = await createBooking(stay(p, "2030-05-20", "2030-05-23"), "WEBSITE", false);
    const cal = await addExternalEvent(p, "2030-05-22", "2030-05-25");
    expect(await code(flow.approve(req.id))).toBe("DATES_UNAVAILABLE");
    await query("UPDATE external_calendars SET is_active = false WHERE id = $1", [cal]);
    expect((await flow.approve(req.id)).booking.status).toBe("AWAITING_PAYMENT");
  });

  it("server-side rules", async () => {
    const p = await makeProperty({ minNights: 3, maxGuests: 2 });
    expect(await code(createBooking(stay(p, "2030-06-01", "2030-06-03"), "WEBSITE", false))).toBe("RULE_VIOLATION");
    expect(await code(createBooking({ ...stay(p, "2030-06-01", "2030-06-05"), guests: 3 }, "WEBSITE", false))).toBe("RULE_VIOLATION");
    expect(await code(createBooking(stay(p, "2030-01-09", "2030-01-13"), "WEBSITE", false))).toBe("RULE_VIOLATION");
    const ok = await createBooking(stay(p, "2030-06-01", "2030-06-04"), "WEBSITE", false);
    expect(ok.nights).toBe(3);
    expect(ok.total_amount).toBe(3 * 5000 + 1000);
    expect(ok.reference).toMatch(/^LS-[A-Z2-9]{8}$/);
    const unpriced = await makeProperty({ nightlyPrice: 0 });
    expect(await code(createBooking(stay(unpriced, "2030-07-01", "2030-07-03"), "WEBSITE", false))).toBe("RULE_VIOLATION");
  });

  it("the exclusion constraint rejects overlap even without app checks", async () => {
    const p = await makeProperty();
    const ins = (r: string, a: string, b: string, status: string) =>
      query(
        `INSERT INTO bookings (reference, property_id, check_in, check_out, nights, guests, guest_name, guest_email, guest_phone, nightly_rate, subtotal, total_amount, deposit_amount, status)
         VALUES ($1,$2,$3::date,$4::date,2,1,'x','x@x.com','+8801700000000',1,2,2,2,$5)`, [r, p, a, b, status]);
    await ins("LS-RAW00001", "2030-07-01", "2030-07-03", "CONFIRMED");
    await expect(ins("LS-RAW00002", "2030-07-02", "2030-07-04", "CONFIRMED")).rejects.toMatchObject({ code: "23P01" });
    await ins("LS-RAW00003", "2030-07-02", "2030-07-04", "PENDING_APPROVAL");
    await expect(query("UPDATE bookings SET status = 'CONFIRMED' WHERE reference = 'LS-RAW00003'")).rejects.toMatchObject({ code: "23P01" });
  });
});
