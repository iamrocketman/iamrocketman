import { existsSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pool } from "@/server/db";
import { call } from "./http";
import { makeProperty } from "./helpers";
import { availabilityFor, resetDateReads } from "@/server/booking/public";
import { databaseDown } from "@/server/errors";
import { pollDue } from "@/components/admin/poll";
import exported from "@/server/exported-photos.json";

// Behaves like Next's data cache: a copy is kept until its tag is cleared, and an old copy
// stays when refreshing it fails.
const store = vi.hoisted(() => new Map<string, { tag: string; value: string }>());
vi.mock("@/server/cache", async (real) => {
  const { orSaved } = await real<typeof import("@/server/cache")>();
  const clear = (tag: string) => [...store].forEach(([k, v]) => v.tag === tag && store.delete(k));
  return {
    orSaved,
    CATALOG_TAG: "catalog", DATES_TAG: "dates",
    cached: (key: string, fn: () => Promise<unknown>, tag = "catalog") => async () => {
      const hit = store.get(key);
      if (hit) return JSON.parse(hit.value);
      const value = await fn();
      store.set(key, { tag, value: JSON.stringify(value) });
      return value;
    },
    catalogChanged: () => clear("catalog"), datesChanged: () => clear("dates"),
  };
});

/** Every query fails the way Neon answers once its monthly quota is used up. */
const quotaUsedUp = () => {
  const err = () => Promise.reject(Object.assign(new Error("Your account or project has exceeded the quota."), { code: "53000" }));
  return vi.spyOn(pool(), "query").mockImplementation(err as never);
};
const block = (p: string, from: string, to: string) =>
  pool().query("INSERT INTO blocked_dates (property_id, start_date, end_date, reason) VALUES ($1, $2, $3, 'x')", [p, from, to]);
const slugOf = async (p: string) => (await pool().query("SELECT slug FROM properties WHERE id = $1", [p])).rows[0].slug as string;

beforeEach(() => {
  store.clear();
  resetDateReads();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("many visitors, or no database", () => {
  it("many visitors at once cost one read of the dates", async () => {
    const p = await makeProperty();
    const spy = vi.spyOn(pool(), "query");
    const all = await Promise.all(Array.from({ length: 200 }, () => availabilityFor(p, "Asia/Dhaka")));
    expect(all.every((a) => a.known && !a.stale)).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("keeps showing the last known dates during an outage, and says they are old", async () => {
    const p = await makeProperty();
    await block(p, "2030-02-01", "2030-02-05");
    const slug = await slugOf(p);
    expect((await call("GET", `/api/properties/${slug}`)).json().availability).toMatchObject({ known: true, stale: false });
    const down = quotaUsedUp();
    vi.useFakeTimers({ now: Date.now() + 60 * 60_000, toFake: ["Date"] });
    const r = await call("GET", `/api/properties/${slug}`);
    expect(r.status).toBe(200);
    expect(r.json().availability).toMatchObject({ known: true, stale: true, unavailable: [{ start: "2030-02-01", end: "2030-02-05" }] });
    // Visitors who follow do not each try the broken database.
    const tries = down.mock.calls.length;
    for (let i = 0; i < 20; i++) await availabilityFor(p, "Asia/Dhaka");
    expect(down.mock.calls.length).toBe(tries);
    // A search by dates still works from the same copy.
    store.set("properties:" + JSON.stringify([null, null, null, [], "recommended", 60]), { tag: "catalog", value: JSON.stringify([{ timezone: "Asia/Dhaka", property: { id: p } }]) });
    expect((await call("GET", "/api/properties?checkIn=2030-02-02&checkOut=2030-02-03")).json()[0].availableForDates).toBe(false);
    expect((await call("GET", "/api/properties?checkIn=2030-02-05&checkOut=2030-02-07")).json()[0].availableForDates).toBe(true);
  });

  it("never shows dates as free when they cannot be known", async () => {
    const p = await makeProperty();
    const slug = await slugOf(p);
    await call("GET", `/api/properties/${slug}`);
    store.delete(`dates:${p}`);
    quotaUsedUp();
    const r = await call("GET", `/api/properties/${slug}/availability`);
    expect([r.status, r.json().known, r.json().checkedAt]).toEqual([200, false, null]);
  });

  it("an old copy is not trusted while the database works", async () => {
    const p = await makeProperty();
    await availabilityFor(p, "Asia/Dhaka");
    await block(p, "2030-03-01", "2030-03-02"); // written behind the cache's back
    vi.useFakeTimers({ now: Date.now() + 11 * 60_000, toFake: ["Date"] });
    expect(await availabilityFor(p, "Asia/Dhaka")).toMatchObject({ stale: false, unavailable: [{ start: "2030-03-01", end: "2030-03-02" }] });
  });

  it("with nothing cached, the pages still have the apartments, but no dates", async () => {
    quotaUsedUp();
    for (const u of ["/api/settings", "/api/amenities", "/api/reviews?all=1"]) expect((await call("GET", u)).status).toBe(200);
    const list = (await call("GET", "/api/properties?sort=price-asc&checkIn=2030-02-01&checkOut=2030-02-03&availableOnly=true")).json();
    expect(list.length).toBe(2);
    expect(list[0].nightlyPrice).toBeLessThanOrEqual(list[1].nightlyPrice);
    expect(list.some((p: object) => "availableForDates" in p)).toBe(false);
    const d = (await call("GET", `/api/properties/${list[0].slug}`)).json();
    expect(d.availability.known).toBe(false);
    expect(d.images[0].url).toMatch(/^\/photos\//);
    expect((await call("GET", "/api/properties/no-such-flat")).status).toBe(503);
  });

  it("answers 503 with a way forward, not a server error, when a booking cannot be read", async () => {
    quotaUsedUp();
    const r = await call("POST", "/api/bookings/lookup", { reference: "LS-ABC123", email: "a@example.com" });
    expect([r.status, r.json().code]).toEqual([503, "UNAVAILABLE"]);
    expect(r.text).not.toMatch(/quota/i);
    expect(databaseDown(Object.assign(new Error("x"), { code: "23505" }))).toBe(false);
  });

  it("a successful booking change clears the cached dates", async () => {
    store.set("dates:x", { tag: "dates", value: "{}" });
    const { route } = await import("@/server/route");
    const post = route(async () => ({ ok: true }));
    await post(new Request("http://localhost:3000/api/bookings", { method: "POST", headers: { origin: "http://localhost:3000" } }), { params: Promise.resolve({}) });
    expect(store.has("dates:x")).toBe(false);
  });
});

describe("less work for the database", () => {
  it("exported photos are files, and old links go to them without a query", async () => {
    expect(exported.length).toBeGreaterThan(0);
    for (const id of exported) for (const w of [384, 828, 1920]) expect(existsSync(path.resolve(import.meta.dirname, `../public/photos/${id}-${w}.webp`))).toBe(true);
    const spy = vi.spyOn(pool(), "query");
    const r = await call("GET", `/api/images/${exported[0]}?w=640`);
    expect([r.status, r.headers.get("location")]).toEqual([307, `/photos/${exported[0]}-1920.webp`]);
    expect(spy).not.toHaveBeenCalled();
  });

  it("an admin tab nobody is using polls every 30 minutes", () => {
    const min = 60_000;
    expect(pollDue(5 * min, 0, 4 * min)).toBe(true);
    expect(pollDue(20 * min, 0, 10 * min)).toBe(false);
    expect(pollDue(41 * min, 0, 10 * min)).toBe(true);
  });
});
