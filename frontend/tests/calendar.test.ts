import { describe, expect, it } from "vitest";
import { query, queryOne } from "@/server/db";
import { addDays } from "@/server/dates";
import { createBooking } from "@/server/booking/service";
import { buildPropertyExport, setFeedSource, syncCalendar } from "@/server/calendar/sync";
import { FeedFetchError } from "@/server/calendar/fetch";
import { parseIcs } from "@/server/calendar/parse";
import { code, makeProperty, stay } from "./helpers";
import { freshDatabasePerTest } from "./http";

// Ported from backend/tests/calendar.rs: Airbnb import, failures, conflicts and the export.

freshDatabasePerTest();

const AIRBNB =
  "BEGIN:VCALENDAR\r\nPRODID:-//Airbnb Inc//Hosting Calendar 0.8.8//EN\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nDTEND;VALUE=DATE:20300203\r\nDTSTART;VALUE=DATE:20300201\r\nUID:res-1@airbnb.com\r\nSUMMARY:Reserved\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nDTEND;VALUE=DATE:20300215\r\nDTSTART;VALUE=DATE:20300210\r\nUID:blk-1@airbnb.com\r\nSUMMARY:Airbnb (Not available)\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";

/** A feed that returns whatever the test last set (text, or an error message). */
function fake(initial: string) {
  let next: { ok: string } | { err: string } = { ok: initial };
  setFeedSource(async () => {
    if ("err" in next) throw new FeedFetchError(next.err);
    return next.ok;
  });
  return { set: (v: { ok: string } | { err: string }) => (next = v) };
}
const addCalendar = async (p: string) =>
  (await queryOne<{ id: string }>("INSERT INTO external_calendars (property_id, url) VALUES ($1, 'https://www.airbnb.com/calendar/ical/1.ics?s=x') RETURNING id", [p]))!.id;
const counts = (r: { added: number; updated: number; removed: number }) => [r.added, r.updated, r.removed];

describe("calendar sync", () => {
  it("imports, updates, deletes, and blocks requests", async () => {
    const p = await makeProperty();
    const cal = await addCalendar(p);
    const feed = fake(AIRBNB);
    const r1 = await syncCalendar(cal, "test");
    expect(r1.ok, r1.message ?? "").toBe(true);
    expect(counts(r1)).toEqual([2, 0, 0]);
    expect(await code(createBooking(stay(p, "2030-02-02", "2030-02-04"), "WEBSITE", false))).toBe("DATES_UNAVAILABLE");
    await createBooking(stay(p, "2030-02-03", "2030-02-05"), "WEBSITE", false); // Airbnb checkout day is bookable
    feed.set({
      ok: AIRBNB.replace("DTEND;VALUE=DATE:20300215", "DTEND;VALUE=DATE:20300216").replace(
        "BEGIN:VEVENT\r\nDTEND;VALUE=DATE:20300203\r\nDTSTART;VALUE=DATE:20300201\r\nUID:res-1@airbnb.com\r\nSUMMARY:Reserved\r\nEND:VEVENT\r\n", ""),
    });
    expect(counts(await syncCalendar(cal, "test"))).toEqual([0, 1, 1]);
    expect((await query<{ end_date: string }>("SELECT end_date FROM external_calendar_events WHERE calendar_id = $1", [cal])).map((r) => r.end_date)).toEqual(["2030-02-16"]);
    expect(counts(await syncCalendar(cal, "test"))).toEqual([0, 0, 0]); // idempotent
    await createBooking(stay(p, "2030-02-01", "2030-02-03"), "WEBSITE", false);
  });

  it("a failed feed keeps the blocks and records the error", async () => {
    const p = await makeProperty();
    const cal = await addCalendar(p);
    const feed = fake(AIRBNB);
    expect((await syncCalendar(cal, "test")).ok).toBe(true);
    for (const bad of [{ err: "Calendar feed returned HTTP 404" }, { ok: "<html>error</html>" }]) {
      feed.set(bad);
      expect((await syncCalendar(cal, "test")).ok).toBe(false);
    }
    expect((await queryOne<{ n: number }>("SELECT count(*)::int AS n FROM external_calendar_events WHERE calendar_id = $1", [cal]))!.n).toBe(2);
    const c = (await queryOne<{ last_error: string | null; last_success_at: Date | null }>("SELECT last_error, last_success_at FROM external_calendars WHERE id = $1", [cal]))!;
    expect(c.last_error).not.toBeNull();
    expect(c.last_success_at).not.toBeNull();
    expect((await queryOne<{ n: number }>("SELECT count(*)::int AS n FROM calendar_sync_logs WHERE calendar_id = $1 AND NOT ok", [cal]))!.n).toBe(2);
  });

  it("flags imported reservations that overlap direct bookings", async () => {
    const p = await makeProperty();
    await createBooking(stay(p, "2030-02-02", "2030-02-04"), "ADMIN", true);
    const cal = await addCalendar(p);
    fake(AIRBNB);
    expect((await syncCalendar(cal, "test")).conflicts).toBe(1);
  });

  it("the export has confirmed stays and blocks only", async () => {
    const p = await makeProperty();
    const a = addDays("2030-01-10", 10);
    const conf = await createBooking(stay(p, a, addDays(a, 3)), "ADMIN", true);
    await createBooking(stay(p, addDays(a, 20), addDays(a, 22)), "WEBSITE", false);
    const bs = addDays(a, 40);
    await query("INSERT INTO blocked_dates (property_id, start_date, end_date) VALUES ($1, $2, $3)", [p, bs, addDays(bs, 2)]);
    const cal = await addCalendar(p);
    fake(AIRBNB);
    await syncCalendar(cal, "test"); // imported events must not be re-exported
    const { ical_export_token: token } = (await queryOne<{ ical_export_token: string }>("SELECT ical_export_token FROM properties WHERE id = $1", [p]))!;
    const ics = (await buildPropertyExport(token))!;
    expect(parseIcs(ics, "Asia/Dhaka").events.map((e) => [e.start, e.end])).toEqual([[conf.check_in, conf.check_out], [bs, addDays(bs, 2)]]);
    expect(ics).not.toContain("g@example.com");
    expect(ics).not.toContain("Test Guest");
    expect(await buildPropertyExport("wrong")).toBeNull();
  });
});
