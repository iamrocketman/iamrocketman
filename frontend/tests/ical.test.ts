import { describe, expect, it } from "vitest";
import { buildIcs, parseIcs } from "@/server/calendar/parse";

const DHAKA = "Asia/Dhaka";
const AIRBNB =
  "BEGIN:VCALENDAR\r\nPRODID;X-RICAL-TZSOURCE=TZINFO:-//Airbnb Inc//Hosting Calendar 0.8.8//EN\r\nCALSCALE:GREGORIAN\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nDTEND;VALUE=DATE:20300203\r\nDTSTART;VALUE=DATE:20300201\r\nUID:1418fb94e984-a1b2c3@airbnb.com\r\nDESCRIPTION:Reservation URL: https://www.airbnb.com/hosting/reservations/details/HMABCDEFGH\\nPhone Num\r\n ber (Last 4 Digits): 1234\r\nSUMMARY:Reserved\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nDTEND;VALUE=DATE:20300215\r\nDTSTART;VALUE=DATE:20300210\r\nUID:7f5d-blocked@airbnb.com\r\nSUMMARY:Airbnb (Not available)\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20300301\r\nDTEND;VALUE=DATE:20300305\r\nUID:cancelled@airbnb.com\r\nSTATUS:CANCELLED\r\nSUMMARY:Reserved\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";

describe("iCal parser (ported from backend/src/calendar/parse.rs tests)", () => {
  it("airbnb all-day events", () => {
    expect(parseIcs(AIRBNB, DHAKA).events).toEqual([
      { uid: "1418fb94e984-a1b2c3@airbnb.com", summary: "Reserved", start: "2030-02-01", end: "2030-02-03" },
      { uid: "7f5d-blocked@airbnb.com", summary: "Airbnb (Not available)", start: "2030-02-10", end: "2030-02-15" },
    ]);
  });

  it("UTC date-times become Dhaka dates", () => {
    const e = parseIcs("BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:x\nDTSTART:20300101T200000Z\nDTEND:20300103T050000Z\nEND:VEVENT\nEND:VCALENDAR", DHAKA).events[0];
    expect([e.start, e.end]).toEqual(["2030-01-02", "2030-01-03"]);
  });

  it("TZID and missing DTEND", () => {
    const r = parseIcs(
      "BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:a\nDTSTART;TZID=Europe/London:20300701T150000\nDTEND;TZID=Europe/London:20300703T100000\nEND:VEVENT\nBEGIN:VEVENT\nUID:b\nDTSTART;VALUE=DATE:20300801\nEND:VEVENT\nBEGIN:VEVENT\nUID:c\nDTSTART;VALUE=DATE:20300901\nDURATION:P3D\nBEGIN:VALARM\nTRIGGER:-PT15M\nEND:VALARM\nEND:VEVENT\nEND:VCALENDAR",
      DHAKA,
    );
    const get = (u: string) => r.events.find((e) => e.uid === u)!;
    expect([get("a").start, get("a").end]).toEqual(["2030-07-01", "2030-07-03"]);
    expect([get("b").start, get("b").end]).toEqual(["2030-08-01", "2030-08-02"]);
    expect([get("c").start, get("c").end]).toEqual(["2030-09-01", "2030-09-04"]);
  });

  it("dedupes UIDs (last wins) and rejects non-calendars", () => {
    const ics = "BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:d\nDTSTART;VALUE=DATE:20300101\nDTEND;VALUE=DATE:20300102\nEND:VEVENT\nBEGIN:VEVENT\nUID:d\nDTSTART;VALUE=DATE:20300105\nDTEND;VALUE=DATE:20300107\nEND:VEVENT\nEND:VCALENDAR";
    expect(parseIcs(ics, DHAKA).events).toEqual([{ uid: "d", summary: "", start: "2030-01-05", end: "2030-01-07" }]);
    expect(() => parseIcs("<html>Login required</html>", DHAKA)).toThrow();
  });

  it("local times cross the date line into Dhaka, and a DST gap is a warning", () => {
    const r = parseIcs(
      "BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:ny\nDTSTART;TZID=America/New_York:20300115T230000\nDTEND;TZID=America/New_York:20300117T090000\nEND:VEVENT\nBEGIN:VEVENT\nUID:gap\nDTSTART;TZID=America/New_York:20300310T023000\nEND:VEVENT\nEND:VCALENDAR",
      DHAKA,
    );
    expect(r.events).toEqual([{ uid: "ny", summary: "", start: "2030-01-16", end: "2030-01-17" }]);
    expect(r.warnings.join()).toContain("Nonexistent local time");
  });
});

describe("iCal export", () => {
  it("escapes, folds at 75 octets and uses CRLF", () => {
    const ics = buildIcs("Lakeview Stay – Dollevera, Sector 3; test", [
      { uid: "booking-1@lakeviewstay", start: "2030-01-05", end: "2030-01-08", summary: "Reserved (Lakeview Stay direct booking)", stamp: new Date("2030-01-01T10:20:30Z") },
    ]);
    expect(ics).toContain("X-WR-CALNAME:Lakeview Stay – Dollevera\\, Sector 3\; test\r\n");
    expect(ics).toContain("DTSTAMP:20300101T102030Z\r\nDTSTART;VALUE=DATE:20300105\r\nDTEND;VALUE=DATE:20300108\r\n");
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    const long = buildIcs("x".repeat(200), []);
    for (const line of long.split("\r\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
  });
});
