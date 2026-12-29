import { describe, expect, it } from "vitest";
import { pool, query, queryOne } from "@/server/db";
import { addDays } from "@/server/dates";
import { upsertAdmin } from "@/server/auth";
import { purgeOldIdPhotos } from "@/server/booking/details";
import { addExternalEvent, makeProperty, withGuestDetails } from "./helpers";
import { call, freshDatabasePerTest, signIn } from "./http";

// the HTTP surface, auth, CSRF, uploads and every admin endpoint.

freshDatabasePerTest();

const TODAY = "2030-01-10";
const login = () => signIn("ADMIN", "owner@example.com");
const PNG = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de", "hex");

function photoForm(files: [string, Uint8Array][]) {
  const f = new FormData();
  for (const [name, bytes] of files) f.append("files", new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }), name);
  return f;
}

describe("HTTP surface", () => {
  it("health and the OpenAPI spec", async () => {
    const r = await call("GET", "/healthz", undefined, null, null);
    expect([r.status, r.json().database]).toEqual([200, true]);
    expect((await call("GET", "/api/openapi.json", undefined, null, null)).status).toBe(401);
    const cookie = await login();
    const s = await call("GET", "/api/openapi.json", undefined, cookie, null);
    expect(s.status).toBe(200);
    expect(typeof s.json().paths["/api/bookings"].post).toBe("object");
  });

  it("admin routes require a session and reject bad credentials", async () => {
    for (const uri of ["/api/admin/dashboard", "/api/admin/bookings", "/api/auth/me"]) expect((await call("GET", uri, undefined, null, null)).status, uri).toBe(401);
    expect((await call("GET", "/api/admin/dashboard", undefined, "lakeviewstay_session=forged", null)).status).toBe(401);
    await upsertAdmin("owner@example.com", "a-long-test-password", null);
    const r = await call("POST", "/api/auth/login", { email: "owner@example.com", password: "wrong-password" });
    expect([r.status, r.json().code]).toEqual([401, "INVALID_CREDENTIALS"]);
    const cookie = await login();
    const d = await call("GET", "/api/admin/dashboard", undefined, cookie, null);
    expect(d.status).toBe(200);
    expect(d.headers.get("cache-control")).toBe("no-store");
    await call("POST", "/api/auth/logout", {}, cookie);
    expect((await call("GET", "/api/admin/dashboard", undefined, cookie, null)).status).toBe(401);
  });

  it("CSRF blocks cross-site writes", async () => {
    const cookie = await login();
    const p = await makeProperty();
    const body = { propertyId: p, startDate: "2030-05-01", endDate: "2030-05-03" };
    expect((await call("POST", "/api/admin/blocks", body, cookie, "https://evil.example")).status).toBe(403);
    const r = await call("POST", "/api/admin/blocks", body, cookie);
    expect(r.status, r.text).toBe(201);
  });

  it("the guest booking flow over HTTP", async () => {
    const p = await makeProperty();
    const ci = addDays(TODAY, 30), co = addDays(TODAY, 33);
    const req = withGuestDetails({ propertyId: p, checkIn: ci, checkOut: co, guests: 2, guestName: "Rahim Uddin", guestEmail: "Rahim@Example.com", guestPhone: "+880 1712 345678", guestMessage: "Arriving late" });
    let r = await call("POST", "/api/bookings", { ...req, guestEmail: "nope", checkOut: ci });
    expect(r.status).toBe(422);
    expect(typeof r.json().errors.guestEmail).toBe("string");
    expect(typeof r.json().errors.checkOut).toBe("string");
    r = await call("POST", "/api/bookings", req);
    expect(r.status, r.text).toBe(201);
    expect([r.json().status, r.json().totalAmount]).toEqual(["PENDING_APPROVAL", 3 * 5000 + 1000]);
    const reference: string = r.json().reference;
    r = await call("POST", "/api/bookings/lookup", { reference: reference.toLowerCase(), email: "rahim@example.com" });
    expect([r.status, r.json().status]).toEqual([200, "PENDING_APPROVAL"]);
    expect(r.text).not.toContain("Dhanmondi");
    expect(r.text).not.toContain("Karim");
    expect(r.json()).not.toHaveProperty("idPhoto");
    expect((await call("POST", "/api/bookings/lookup", { reference, email: "other@example.com" })).status).toBe(404);
    // the booking number works with the email or the phone number, however it is typed
    for (const [contact, status] of [["Rahim@example.com", 200], ["01712345678", 200], ["+880 1712-345678", 200], ["01712345679", 404], ["345678", 404], ["other@example.com", 404]] as const)
      expect((await call("POST", "/api/bookings/lookup", { reference, contact })).status, contact).toBe(status);
    const cookie = await login();
    const { id } = (await queryOne<{ id: string }>("SELECT id FROM bookings WHERE reference = $1", [reference]))!;
    r = await call("POST", `/api/admin/bookings/${id}/confirm`, { notify: false }, cookie);
    expect(r.status, r.text).toBe(200);
    const { slug, ical_export_token: token } = (await queryOne<{ slug: string; ical_export_token: string }>("SELECT slug, ical_export_token FROM properties WHERE id = $1", [p]))!;
    r = await call("GET", `/api/properties/${slug}`, undefined, null, null);
    expect(r.status).toBe(200);
    expect(r.json().availability.unavailable[0].start).toBe(ci);
    expect(r.json()).not.toHaveProperty("addressLine");
    r = await call("POST", "/api/bookings", { ...req, guestEmail: "someone@example.com" });
    expect([r.status, r.json().code, Array.isArray(r.json().data.unavailable)]).toEqual([409, "DATES_UNAVAILABLE", true]);
    r = await call("GET", `/api/ical/${token}.ics`, undefined, null, null);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toMatch(/^text\/calendar/);
    expect(r.text).toContain(`DTSTART;VALUE=DATE:${ci.replaceAll("-", "")}`);
    expect(r.text).not.toContain("Rahim");
    expect((await call("GET", "/api/ical/not-a-token.ics", undefined, null, null)).status).toBe(404);
  });

  it("the booking endpoint is rate limited", async () => {
    const p = await makeProperty();
    let last = 0;
    for (let i = 0; i < 8; i++)
      last = (await call("POST", "/api/bookings", { propertyId: p, checkIn: "x", checkOut: "y", guests: 1, guestName: "", guestEmail: "", guestPhone: "" })).status;
    expect(last).toBe(429);
  });

  it("changing the email doesn't get around the limit on requests: the phone number counts too", async () => {
    const p = await makeProperty();
    const ask = (i: number) => call("POST", "/api/bookings", withGuestDetails({
      propertyId: p, checkIn: addDays(TODAY, 30 + i * 5), checkOut: addDays(TODAY, 33 + i * 5), guests: 2,
      guestName: "Rahim Uddin", guestEmail: `rahim${i}@example.com`, guestPhone: i % 2 ? "01712345678" : "+880 1712-345678" }));
    for (let i = 0; i < 5; i++) expect((await ask(i)).status).toBe(201);
    const r = await ask(5);
    expect([r.status, r.json().message]).toEqual([429, expect.stringContaining("several requests recently")]);
  });

  it("image upload checks magic bytes, and serves the photo", async () => {
    const cookie = await login();
    const p = await makeProperty();
    expect((await call("POST", `/api/admin/properties/${p}/images`, photoForm([["evil.jpg", Buffer.from("<svg onload=alert(1)>")]]), cookie)).status).toBe(400);
    const r = await call("POST", `/api/admin/properties/${p}/images`, photoForm([["photo.png", PNG]]), cookie);
    expect(r.status, r.text).toBe(201);
    const res = await (await import("@/app/api/images/[id]/route")).GET(new Request(`http://localhost:3000${r.json()[0].url}`), { params: Promise.resolve({ id: r.json()[0].id }) });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await res.arrayBuffer()).equals(PNG)).toBe(true);
    // Resized copies (our own, not Vercel's paid optimizer): WebP, width rounded up to a known size, never enlarged.
    const sharp = (await import("sharp")).default;
    const jpg = await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#b51f26" } }).jpeg().toBuffer();
    const up = (await call("POST", `/api/admin/properties/${p}/images`, photoForm([["room.jpg", jpg]]), cookie)).json()[0];
    const get = (w: string) => import("@/app/api/images/[id]/route").then((m) => m.GET(new Request(`http://localhost:3000${up.url}?w=${w}`), { params: Promise.resolve({ id: up.id }) }));
    const meta = async (r: Response) => sharp(Buffer.from(await r.arrayBuffer())).metadata();
    // Odd widths and cache-busting extras are redirected to the one canonical URL per size.
    for (const odd of ["600", "640&x=1", "0640"]) {
      const r3 = await get(odd);
      expect([r3.status, r3.headers.get("location")]).toEqual([308, `${up.url}?w=640`]);
    }
    let small = await get("640");
    expect([small.headers.get("content-type"), small.headers.get("cache-control")]).toEqual(["image/webp", "public, max-age=31536000, s-maxage=31536000, immutable"]);
    expect((await meta(small)).width).toBe(640);
    small = await get("3840");
    expect((await meta(small)).width).toBe(1200);
    // A file sharp cannot read is sent as it is, not as a broken picture.
    expect((await get("64")).status).toBe(200);
    const bad = await (await import("@/app/api/images/[id]/route")).GET(new Request(`http://localhost:3000${r.json()[0].url}?w=64`), { params: Promise.resolve({ id: r.json()[0].id }) });
    expect([bad.status, bad.headers.get("content-type")]).toEqual([200, "image/png"]);
  });

  it("calendar URLs are validated and masked", async () => {
    const cookie = await login();
    const p = await makeProperty();
    expect((await call("POST", `/api/admin/properties/${p}/calendars`, { url: "http://169.254.169.254/latest" }, cookie)).status).toBe(422);
    const r = await call("POST", `/api/admin/properties/${p}/calendars`, { url: "https://www.airbnb.com/calendar/ical/12345678.ics?s=topsecret" }, cookie);
    expect(r.status).toBe(201);
    expect(r.json().ok).toBe(false); // offline test feed: error recorded, not crashed
    const body = (await call("GET", `/api/admin/properties/${p}`, undefined, cookie, null)).text;
    expect(body).not.toContain("topsecret");
    expect(body).toContain("/api/ical/");
  });
});

describe("roles and the full admin surface", () => {
  it("the STAFF role is restricted, and deactivation revokes access", async () => {
    const admin = await login();
    const p = await makeProperty();
    const r = await call("POST", "/api/admin/users", { email: "staff@example.com", role: "STAFF", password: "staff-password-123" }, admin);
    expect(r.status, r.text).toBe(201);
    const staffId = r.json().id;
    const staff = (await call("POST", "/api/auth/login", { email: "staff@example.com", password: "staff-password-123" })).cookie();
    for (const uri of ["/api/admin/bookings", "/api/admin/dashboard", "/api/admin/properties"]) expect((await call("GET", uri, undefined, staff, null)).status, uri).toBe(200);
    expect((await call("GET", "/api/admin/users", undefined, staff, null)).status).toBe(403);
    expect((await call("GET", "/api/admin/audit-logs", undefined, staff, null)).status).toBe(403);
    const settings = { businessName: "X", phone: "", whatsapp: "", email: "", address: "", facebookUrl: "", instagramUrl: "", notificationEmail: "" };
    expect((await call("PUT", "/api/admin/settings", settings, staff)).status).toBe(403);
    expect((await call("DELETE", `/api/admin/properties/${p}`, undefined, staff)).status).toBe(403);
    expect((await call("POST", `/api/admin/properties/${p}/calendars`, { url: "https://www.airbnb.com/calendar/ical/1.ics" }, staff)).status).toBe(403);
    const { id: me } = (await queryOne<{ id: string }>("SELECT id::text FROM users WHERE email = 'owner@example.com'"))!;
    expect((await call("PATCH", `/api/admin/users/${me}`, { role: "STAFF" }, admin)).status).toBe(400);
    expect((await call("PATCH", `/api/admin/users/${staffId}`, { isActive: false }, admin)).status).toBe(204);
    expect((await call("GET", "/api/admin/bookings", undefined, staff, null)).status).toBe(401);
    expect((await call("POST", "/api/auth/login", { email: "staff@example.com", password: "staff-password-123" })).status).toBe(401);
  });

  async function insertConfirmed(p: string, ci: string, co: string, reference: string) {
    const n = (Date.parse(co) - Date.parse(ci)) / 86400000;
    return (await queryOne<{ id: string }>(
      `INSERT INTO bookings (reference, property_id, check_in, check_out, nights, guests, guest_name, guest_email, guest_phone,
                             nightly_rate, subtotal, cleaning_fee, total_amount, deposit_amount, status, confirmed_at)
       VALUES ($1,$2,$3,$4,$5,2,'Seeded Guest','seed@example.com','+8801700000000',5000,$6,1000,$7,$7,'CONFIRMED',now()) RETURNING id`,
      [reference, p, ci, co, n, 5000 * n, 5000 * n + 1000]))!.id;
  }

  it("every admin endpoint works, and the dashboard numbers are right", async () => {
    const c = await login();
    const p = await makeProperty();
    const m0 = "2030-01-01", m1 = "2030-02-01", days = 31;
    const a = await insertConfirmed(p, addDays(m0, -2), addDays(m0, 3), "LS-AAAAAAAA");
    await insertConfirmed(p, addDays(m0, 10), addDays(m0, 12), "LS-BBBBBBBB");
    const old = await insertConfirmed(p, addDays(m0, -40), addDays(m0, -38), "LS-CCCCCCCC");
    await addExternalEvent(p, addDays(m0, 20), addDays(m0, 22));
    await query("INSERT INTO blocked_dates (property_id, start_date, end_date) VALUES ($1,$2,$3)", [p, addDays(m0, 24), addDays(m0, 26)]);
    const get = async (uri: string) => {
      const r = await call("GET", uri, undefined, c, null);
      expect(r.status, `GET ${uri}: ${r.text}`).toBe(200);
      return r.json();
    };
    const send = async (m: string, uri: string, body: unknown, want: number) => {
      const r = await call(m, uri, body, c);
      expect(r.status, `${m} ${uri}: ${r.text}`).toBe(want);
      return r.json();
    };
    const d = await get("/api/admin/dashboard");
    expect(d.monthlyRevenue).toBe(3 * 5000 + 2 * 5000 + 1000);
    expect(Math.abs(d.occupancyRate - 7 / days)).toBeLessThan(1e-9);
    // bookings
    const list = await get("/api/admin/bookings?q=LS-AAAA&status=CONFIRMED&when=all&page=1&perPage=10");
    expect([list.total, list.perPage]).toEqual([1, 10]);
    await get("/api/admin/bookings?when=upcoming");
    await get("/api/admin/bookings?when=past");
    expect((await get(`/api/admin/bookings/${a}`)).booking.reference).toBe("LS-AAAAAAAA");
    await send("PATCH", `/api/admin/bookings/${a}`, { internalNotes: "VIP", guests: 3 }, 200);
    await send("POST", `/api/admin/bookings/${a}/payments`, { amount: 10000, method: "BKASH" }, 201);
    expect((await get(`/api/admin/bookings/${a}`)).booking.paymentStatus).toBe("PARTIALLY_PAID");
    expect((await send("POST", `/api/admin/bookings/${old}/complete`, {}, 200)).status).toBe("COMPLETED");
    const nb = await send("POST", "/api/admin/bookings", { propertyId: p, checkIn: addDays(TODAY, 60), checkOut: addDays(TODAY, 63), guests: 2, guestName: "Phone Guest", guestEmail: "phone@example.com", guestPhone: "+8801711111111" }, 201);
    expect(nb.status).toBe("CONFIRMED");
    await send("POST", `/api/admin/bookings/${nb.id}/complete`, {}, 409); // not checked out yet
    expect((await send("POST", `/api/admin/bookings/${nb.id}/cancel`, { notify: false, reason: "Changed plans" }, 200)).status).toBe("CANCELLED");
    // calendar & blocks
    const kinds = (await get(`/api/admin/calendar?propertyId=${p}&from=${m0}&to=${m1}`)).map((e: { kind: string }) => e.kind);
    for (const k of ["direct", "external", "block"]) expect(kinds).toContain(k);
    const blk = await send("POST", "/api/admin/blocks", { propertyId: p, startDate: addDays(TODAY, 90), endDate: addDays(TODAY, 92), reason: "Maintenance" }, 201);
    await send("DELETE", `/api/admin/blocks/${blk.id}`, {}, 204);
    // properties, amenities, photos, calendars
    const am = await send("POST", "/api/admin/amenities", { name: "Prayer mat", icon: "Check", category: "General" }, 201);
    expect((await get("/api/admin/amenities")).some((x: { key: string }) => x.key === "prayer-mat")).toBe(true);
    const body = {
      name: "New Flat", slug: "new-flat", status: "INACTIVE", isPlaceholder: false, isFeatured: false, summary: "", description: "", addressLine: "Private",
      approxLocation: "Uttara", area: "Uttara", city: "Dhaka", latitude: 23.87, longitude: 90.39, bedrooms: 1, beds: 1, bathrooms: 1, maxGuests: 2,
      sizeSqft: 1200, nightlyPrice: 3000, cleaningFee: 0, minNights: 1, maxNights: 30, checkInTime: "13:00", checkOutTime: "11:00",
      houseRules: ["No smoking", " "], sortOrder: 5, amenityIds: [am.id],
    };
    const np = await send("POST", "/api/admin/properties", body, 201);
    expect([np.houseRules, np.sizeSqft, np.amenities[0].name]).toEqual([["No smoking"], 1200, "Prayer mat"]);
    await send("POST", "/api/admin/properties", { ...body, slug: "bad-size", sizeSqft: 5 }, 422);
    await send("POST", "/api/admin/properties", body, 409); // duplicate slug
    expect((await send("PUT", `/api/admin/properties/${np.id}`, { ...body, name: "Renamed Flat" }, 200)).name).toBe("Renamed Flat");
    // private arrival details: saved, kept when a client leaves them out, and validated
    const arrival = { unitDetails: "Flat B2, 2nd floor", accessInstructions: "Collect the keys from the security guard", wifiName: "Home", wifiPassword: "secret99", mapsUrl: "https://maps.app.goo.gl/x" };
    expect((await send("PUT", `/api/admin/properties/${np.id}`, { ...body, ...arrival }, 200)).wifiPassword).toBe("secret99");
    expect((await send("PUT", `/api/admin/properties/${np.id}`, body, 200)).accessInstructions).toBe(arrival.accessInstructions);
    await send("PUT", `/api/admin/properties/${np.id}`, { ...body, ...arrival, mapsUrl: "javascript:alert(1)" }, 422);
    // a save from an editor opened before a newer save is refused (an old tab can't undo changes)
    const opened = (await get(`/api/admin/properties/${np.id}`)).updatedAt;
    await new Promise((r) => setTimeout(r, 5));
    await send("PUT", `/api/admin/properties/${np.id}`, { ...body, isPlaceholder: false, updatedAt: opened }, 200);
    await send("PUT", `/api/admin/properties/${np.id}`, { ...body, isPlaceholder: true, updatedAt: opened }, 409);
    const fresh = await get(`/api/admin/properties/${np.id}`);
    expect(fresh.isPlaceholder).toBe(false);
    await send("PUT", `/api/admin/properties/${np.id}`, { ...body, updatedAt: fresh.updatedAt }, 200);
    const before = (await get(`/api/admin/properties/${np.id}`)).icalExportUrl;
    const after = (await send("POST", `/api/admin/properties/${np.id}/ical-token`, {}, 200)).icalExportUrl;
    expect(after).not.toBe(before);
    await get("/api/admin/properties");
    // photos: upload two, reorder, alt text, delete
    const imgs = await send("POST", `/api/admin/properties/${np.id}/images`, photoForm([["a.png", PNG], ["b.png", PNG]]), 201);
    const [i1, i2] = [imgs[0].id, imgs[1].id];
    await send("PUT", `/api/admin/properties/${np.id}/images/order`, { ids: [i2, i1] }, 204);
    await send("PATCH", `/api/admin/images/${i2}`, { alt: "Living room" }, 204);
    const pr = await get(`/api/admin/properties/${np.id}`);
    expect([pr.images[0].id, pr.images[0].alt]).toEqual([i2, "Living room"]);
    await send("DELETE", `/api/admin/images/${i1}`, {}, 204);
    const added = await send("POST", `/api/admin/properties/${np.id}/calendars`, { url: "https://www.airbnb.com/calendar/ical/9.ics?s=x" }, 201);
    const calId = added.calendarId;
    await send("PATCH", `/api/admin/calendars/${calId}`, { isActive: false, name: "Airbnb main" }, 204);
    await send("POST", `/api/admin/calendars/${calId}/sync`, {}, 200);
    expect((await get(`/api/admin/calendars/${calId}/logs`)).length).toBeGreaterThan(0);
    await send("POST", "/api/admin/calendars/sync", {}, 200);
    await send("DELETE", `/api/admin/calendars/${calId}`, {}, 204);
    await send("DELETE", `/api/admin/properties/${np.id}`, {}, 204);
    await send("DELETE", `/api/admin/properties/${p}`, {}, 409); // has bookings
    // settings (public endpoint reflects them; notification email stays private)
    const s = { businessName: "Lakeview Stay", phone: "+880 1700-000000", whatsapp: "+880 1700 000000", email: "hello@example.com", address: "Uttara, Dhaka", facebookUrl: "https://facebook.com/x", instagramUrl: "", notificationEmail: "owner@example.com" };
    expect((await send("PUT", "/api/admin/settings", s, 200)).whatsapp).toBe("8801700000000");
    await send("PUT", "/api/admin/settings", { businessName: "X", phone: "", whatsapp: "", email: "", address: "", facebookUrl: "http://insecure", instagramUrl: "", notificationEmail: "" }, 422);
    await get("/api/admin/settings");
    const pub = (await call("GET", "/api/settings", undefined, null, null)).json();
    expect(pub.email).toBe("hello@example.com");
    expect(pub).not.toHaveProperty("notificationEmail");
    // reviews: unpublished hidden publicly until published
    await send("POST", "/api/admin/reviews", { propertyId: p, guestName: "Karim", rating: 5, comment: "Very clean and quiet.", isPublished: false }, 201);
    const rid = (await get("/api/admin/reviews"))[0].id;
    expect((await call("GET", "/api/reviews", undefined, null, null)).json().length).toBe(0);
    await send("PATCH", `/api/admin/reviews/${rid}`, { isPublished: true }, 204);
    expect((await call("GET", "/api/reviews", undefined, null, null)).json()[0].guestName).toBe("Karim");
    await send("DELETE", `/api/admin/reviews/${rid}`, {}, 204);
    // users & audit
    await get("/api/admin/users");
    const audit = await get("/api/admin/audit-logs?limit=50");
    expect(audit.some((e: { action: string }) => e.action === "payment.recorded")).toBe(true);
    expect(audit.some((e: { ip: string }) => e.ip === "198.51.100.9")).toBe(true);
  });

  it("a booking request needs guest details, and the ID photo stays private", async () => {
    const p = await makeProperty();
    const base = { propertyId: p, checkIn: addDays(TODAY, 40), checkOut: addDays(TODAY, 42), guests: 2, guestName: "Nadia Islam", guestEmail: "nadia@example.com", guestPhone: "+8801712345678" };
    let r = await call("POST", "/api/bookings", base);
    expect(r.status).toBe(422);
    for (const f of ["homeAddress", "emergencyName", "emergencyPhone", "idPhoto", "acceptTerms"]) expect(typeof r.json().errors[f], f).toBe("string");
    expect(typeof (await call("POST", "/api/bookings", { ...withGuestDetails(base), acceptTerms: false })).json().errors.acceptTerms).toBe("string");
    r = await call("POST", "/api/bookings", { ...withGuestDetails(base), idPhoto: `data:image/jpeg;base64,${Buffer.from("<svg onload=alert(1)>").toString("base64")}` });
    expect(r.status).toBe(422);
    expect(typeof r.json().errors.idPhoto).toBe("string");
    expect(typeof (await call("POST", "/api/bookings", { ...withGuestDetails(base), otherAdults: ["A Name", "B Name"] })).json().errors.otherAdults).toBe("string");
    r = await call("POST", "/api/bookings", { ...withGuestDetails(base), idPhoto: "A".repeat(8 * 1024 * 1024) });
    expect([r.status, r.json().code]).toEqual([413, "TOO_LARGE"]);
    expect((await queryOne<{ n: number }>("SELECT count(*)::int AS n FROM bookings"))!.n).toBe(0);
    r = await call("POST", "/api/bookings", withGuestDetails(base));
    expect(r.status, r.text).toBe(201);
    const { id } = (await queryOne<{ id: string }>("SELECT id FROM bookings WHERE reference = $1", [r.json().reference]))!;
    const cookie = await login();
    await call("POST", `/api/admin/bookings/${id}/confirm`, { notify: false }, cookie);
    expect((await call("POST", "/api/bookings", { ...withGuestDetails(base), guestEmail: "other@example.com" })).status).toBe(409);
    expect((await queryOne<{ n: number }>("SELECT count(*)::int AS n FROM booking_guest_details"))!.n).toBe(1);
    let det = (await call("GET", `/api/admin/bookings/${id}`, undefined, cookie, null)).json();
    const g = det.guestDetails;
    expect([g.homeAddress, g.emergencyPhone, g.otherAdults[0], g.hasIdPhoto]).toEqual(["House 5, Road 3, Dhanmondi, Dhaka", "+8801811111111", "Salma Begum", true]);
    expect(g.termsText).toContain("damage");
    expect(typeof g.termsAcceptedAt).toBe("string");
    expect(det.booking).not.toHaveProperty("homeAddress");
    const url = `/api/admin/bookings/${id}/id-photo`;
    const ph = await call("GET", url, undefined, cookie, null);
    expect(ph.status).toBe(200);
    expect(ph.headers.get("content-type")).toBe("image/jpeg");
    expect(ph.headers.get("cache-control")).toContain("no-store");
    expect((await queryOne<{ n: number }>("SELECT count(*)::int AS n FROM audit_logs WHERE action = 'booking.id_photo_viewed'"))!.n).toBe(1);
    expect((await call("GET", url, undefined, null, null)).status).toBe(401);
    expect((await call("GET", url, undefined, "lakeviewstay_guest=not-an-admin", null)).status).toBe(401);
    await query("UPDATE bookings SET status = 'CANCELLED', cancelled_at = now() - interval '31 days' WHERE id = $1", [id]);
    expect(await purgeOldIdPhotos(pool())).toBe(1);
    expect((await call("GET", url, undefined, cookie, null)).status).toBe(404);
    det = (await call("GET", `/api/admin/bookings/${id}`, undefined, cookie, null)).json();
    expect([det.guestDetails.hasIdPhoto, typeof det.guestDetails.idPhotoPurgedAt, det.guestDetails.emergencyName]).toEqual([false, "string", "Karim Uddin"]);
  });
});

describe("daily cron", () => {
  it("runs only with the cron secret", async () => {
    const prev = process.env.CRON_SECRET;
    const { config } = await import("@/server/env");
    const set = (v: string | null) => ((config as { cronSecret: string | null }).cronSecret = v);
    try {
      set(null);
      expect((await call("GET", "/api/cron/daily", undefined, null, null, { authorization: "Bearer " })).status).toBe(401);
      set("a-cron-secret-for-tests");
      expect((await call("GET", "/api/cron/daily", undefined, null, null)).status).toBe(401);
      expect((await call("GET", "/api/cron/daily", undefined, null, null, { authorization: "Bearer wrong" })).status).toBe(401);
      const r = await call("GET", "/api/cron/daily", undefined, null, null, { authorization: "Bearer a-cron-secret-for-tests" });
      expect(r.status, r.text).toBe(200);
      expect(r.json()).toMatchObject({ calendars: 0, calendarFailures: 0 });
    } finally {
      set(prev ?? null);
    }
  });
});

describe("unknown API paths", () => {
  it("get a JSON 404", async () => {
    const r = await call("GET", "/api/no/such/thing", undefined, null, null);
    expect([r.status, r.json().code]).toEqual([404, "NOT_FOUND"]);
  });
});

describe("flood protection", () => {
  it("turns away one visitor's flood before it reaches the database, without blocking others", async () => {
    const { allow } = await import("@/server/throttle");
    const t = 1_000_000;
    for (let i = 0; i < 600; i++) expect(allow("ip:203.0.113.1", 600, 60_000, t)).toBe(true);
    expect(allow("ip:203.0.113.1", 600, 60_000, t)).toBe(false);
    expect(allow("ip:203.0.113.2", 600, 60_000, t)).toBe(true);
    expect(allow("ip:203.0.113.1", 600, 60_000, t + 60_000)).toBe(true); // next minute
    // Through the API: the 601st call in a minute from one address gets 429.
    const { resetThrottle } = await import("@/server/throttle");
    resetThrottle();
    for (let i = 0; i < 600; i++) allow("ip:198.51.100.77", 600, 60_000);
    const r = await call("GET", "/api/settings", undefined, null, null, { "x-forwarded-for": "198.51.100.77" });
    expect([r.status, r.json().code]).toEqual([429, "RATE_LIMITED"]);
    expect((await call("GET", "/api/settings", undefined, null, null, { "x-forwarded-for": "198.51.100.78" })).status).toBe(200);
  });
});
