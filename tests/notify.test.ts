import { createECDH, createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { query, queryOne } from "@/server/db";
import { createBooking } from "@/server/booking/service";
import * as flow from "@/server/booking/flow";
import { backoffSecs, deliver, enqueueEmail, runDue } from "@/server/notify/outbox";
import { raiseAlert } from "@/server/notify/alerts";
import * as notify from "@/server/notify/templates";
import { tick } from "@/server/reminders";
import { addExternalEvent, code, makeProperty, stay } from "./helpers";
import { call, freshDatabasePerTest, outbox, signIn } from "./http";

// the outbox (dedupe, claiming, retries, dead letters),
// Web Push subscriptions, reminders, expiry and host alerts.

freshDatabasePerTest();

const emailsTo = (to: string) => outbox.emails.filter((e) => e.to === to);
const titles = () => outbox.pushes.map((p) => (p.payload as { title: string }).title);

async function booking(ci: string, co: string) {
  const p = await makeProperty();
  return createBooking({ ...stay(p, ci, co), guestName: "Rahim Uddin", guestEmail: "rahim@example.com", guestPhone: "+8801712345678" }, "WEBSITE", false);
}
const rows = async (kind: string) =>
  (await query<{ status: string; attempts: number; has: boolean }>(
    "SELECT status, attempts, body_text IS NOT NULL AS has FROM notification_outbox WHERE kind = $1 ORDER BY created_at", [kind])).map((r) => [r.status, r.attempts, r.has]);
/** Make every unfinished row due now, then run the worker once. */
async function retryNow() {
  await query("UPDATE notification_outbox SET next_attempt_at = now() WHERE status = 'FAILED'");
  await runDue(100);
}
function subscribe(cookie: string, endpoint: string) {
  const k = createECDH("prime256v1");
  k.generateKeys();
  return call("POST", "/api/admin/push/subscribe", { endpoint, keys: { p256dh: k.getPublicKey().toString("base64url"), auth: Buffer.alloc(16, 7).toString("base64url") }, device: "Test phone" }, cookie);
}
const count = async (sql: string) => (await queryOne<{ n: number }>(sql))!.n;

describe("the outbox", () => {
  it("sends the same event once and erases its content", async () => {
    const b = await booking("2030-02-01", "2030-02-03");
    await notify.bookingConfirmed(b);
    await notify.bookingConfirmed(b);
    expect(emailsTo("rahim@example.com").length).toBe(1);
    expect(await rows("booking_confirmed")).toEqual([["SENT", 1, false]]);
  });

  it("retries a failed send with backoff", async () => {
    const b = await booking("2030-02-01", "2030-02-03");
    outbox.failNext = 1;
    await notify.bookingConfirmed(b);
    expect(emailsTo("rahim@example.com")).toEqual([]);
    expect(await rows("booking_confirmed")).toEqual([["FAILED", 1, true]]);
    const { wait } = (await queryOne<{ wait: number }>("SELECT extract(epoch FROM next_attempt_at - now())::float8 AS wait FROM notification_outbox"))!;
    expect(wait).toBeGreaterThanOrEqual(50);
    expect(wait).toBeLessThanOrEqual(61);
    await runDue(100); // not due yet
    expect(emailsTo("rahim@example.com")).toEqual([]);
    await retryNow();
    expect(emailsTo("rahim@example.com").length).toBe(1);
    expect(await rows("booking_confirmed")).toEqual([["SENT", 2, false]]);
    expect([backoffSecs(2), backoffSecs(4)]).toEqual([300, 7200]);
  });

  it("five failures mark it dead and raise one alert", async () => {
    await query("UPDATE site_settings SET notification_email = 'host@example.com' WHERE id = 1");
    const b = await booking("2030-02-01", "2030-02-03");
    outbox.failNext = 5;
    await notify.bookingConfirmed(b);
    for (let i = 0; i < 4; i++) await retryNow();
    expect(await rows("booking_confirmed")).toEqual([["DEAD", 5, false]]);
    expect(await query("SELECT kind, booking_id FROM admin_alerts")).toEqual([{ kind: "NOTIFICATION_FAILED", booking_id: b.id }]);
    expect(emailsTo("host@example.com").filter((m) => m.subject.startsWith("Alert:")).length).toBe(1);
    await retryNow();
    expect(await count("SELECT count(*)::int AS n FROM admin_alerts")).toBe(1);
  });

  it("failing alert notices do not raise more alerts", async () => {
    await query("UPDATE site_settings SET notification_email = 'host@example.com' WHERE id = 1");
    outbox.failNext = 1000;
    await raiseAlert({ kind: "TEST", title: "Test", message: "x", bookingId: null, key: "t1" });
    for (let i = 0; i < 6; i++) await retryNow();
    expect(await count("SELECT count(*)::int AS n FROM notification_outbox WHERE status = 'DEAD' AND is_alert")).toBe(1);
    expect(await count("SELECT count(*)::int AS n FROM admin_alerts")).toBe(1);
  });

  it("only one sender can claim a row, and a stuck claim is retried", async () => {
    const b = await booking("2030-02-01", "2030-02-03");
    const mail = (key: string, to: string, bookingId: string | null) => ({ key, kind: key, to, subject: "s", html: "h", text: "t", replyTo: null, bookingId, isAlert: false });
    const id = (await enqueueEmail(mail("race", "x@example.com", b.id)))!;
    await Promise.all([deliver(id), deliver(id), runDue(10)]);
    expect(emailsTo("x@example.com").length).toBe(1);
    const id2 = (await enqueueEmail(mail("stuck", "y@example.com", null)))!;
    await query("UPDATE notification_outbox SET status = 'SENDING', locked_until = now() + interval '1 minute' WHERE id = $1", [id2]);
    await runDue(10);
    expect(emailsTo("y@example.com")).toEqual([]); // lease still held
    await query("UPDATE notification_outbox SET locked_until = now() - interval '1 second' WHERE id = $1", [id2]);
    await runDue(10);
    expect(emailsTo("y@example.com").length).toBe(1);
  });
});

describe("push and reminders", () => {
  it("hosts get a push for new requests and payments", async () => {
    const host = await signIn("ADMIN", "host@example.com");
    const r = await subscribe(host, "https://fcm.googleapis.com/fcm/send/device-1");
    expect(r.status, r.text).toBe(200);
    const info = r.json();
    expect(info.devices.length).toBe(1);
    expect(info.devices[0].endpointTag).toBe(createHash("sha256").update("https://fcm.googleapis.com/fcm/send/device-1").digest("hex").slice(0, 16));
    expect(info.devices[0]).not.toHaveProperty("endpoint");
    expect(info.publicKey.length).toBeGreaterThan(80);
    const b = await booking("2030-02-01", "2030-02-03");
    await notify.bookingRequested(b);
    expect(outbox.pushes.length).toBe(1);
    const p = outbox.pushes[0].payload as { title: string; url: string; body: string };
    expect([p.title, p.url]).toEqual(["New booking request", "/admin"]);
    expect(p.body).toContain(b.reference);
    expect(p.body).toContain("Rahim");
    // lock screens see this: no surname, email or phone
    for (const s of ["Uddin", "@", "1712"]) expect(p.body).not.toContain(s);
    await notify.paymentSubmitted(b, "BKASH", "01811222333", "TRX12345");
    expect(outbox.pushes.length).toBe(2);
    expect((outbox.pushes[1].payload as { url: string }).url).toBe("/admin/payments");
    await notify.bookingRequested(b);
    expect(outbox.pushes.length).toBe(2);
    const t = await call("POST", "/api/admin/push/test", undefined, host);
    expect([t.status, t.json().queued]).toEqual([200, 1]);
  });

  it("push subscriptions are validated, owned and cleaned up", async () => {
    const host = await signIn("ADMIN", "host@example.com");
    expect((await call("GET", "/api/admin/push")).status).toBe(401);
    for (const bad of ["https://evil.example.com/x", "http://fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x", "https://169.254.169.254/latest"])
      expect((await subscribe(host, bad)).status, bad).toBe(422);
    expect((await subscribe(host, "https://fcm.googleapis.com/fcm/send/gone-1")).status).toBe(200);
    const b = await booking("2030-02-01", "2030-02-03");
    await notify.bookingRequested(b);
    expect(await count("SELECT count(*)::int AS n FROM push_subscriptions")).toBe(0);
    const admin = await signIn("ADMIN", "owner@example.com");
    const staff = await signIn("ADMIN", "cohost@example.com");
    expect((await subscribe(staff, "https://web.push.apple.com/device-2")).status).toBe(200);
    const { id: staffId } = (await queryOne<{ id: string }>("SELECT id FROM users WHERE email = 'cohost@example.com'"))!;
    expect((await call("PATCH", `/api/admin/users/${staffId}`, { isActive: false }, admin)).status).toBe(204);
    expect(await count("SELECT count(*)::int AS n FROM push_subscriptions")).toBe(0);
    // unsubscribe removes only your own device
    expect((await subscribe(host, "https://fcm.googleapis.com/fcm/send/device-3")).status).toBe(200);
    let r = await call("POST", "/api/admin/push/unsubscribe", { endpoint: "https://fcm.googleapis.com/fcm/send/device-3" }, admin);
    expect(r.json().devices.length).toBe(0);
    expect(await count("SELECT count(*)::int AS n FROM push_subscriptions")).toBe(1);
    r = await call("POST", "/api/admin/push/unsubscribe", { endpoint: "https://fcm.googleapis.com/fcm/send/device-3" }, host);
    expect(r.json().devices.length).toBe(0);
  });

  it("waiting requests remind hosts once and expire after 24 hours", async () => {
    const host = await signIn("ADMIN", "host@example.com");
    await subscribe(host, "https://fcm.googleapis.com/fcm/send/device-1");
    const b = await booking("2030-02-01", "2030-02-03");
    await query("UPDATE bookings SET created_at = now() - interval '3 hours' WHERE id = $1", [b.id]);
    await tick();
    await tick();
    expect(titles()).toEqual(["Request waiting 2 hours"]);
    await query("UPDATE bookings SET created_at = now() - interval '25 hours', approval_expires_at = now() - interval '1 hour' WHERE id = $1", [b.id]);
    await tick();
    expect((await queryOne<{ status: string }>("SELECT status FROM bookings WHERE id = $1", [b.id]))!.status).toBe("REJECTED");
    const mails = emailsTo("rahim@example.com");
    expect(mails.length).toBe(1);
    expect(mails[0].text).toContain("not able to reply");
    expect(mails[0].text.toLowerCase()).not.toContain("reject");
    const alerts = await call("GET", "/api/admin/alerts", undefined, host);
    expect([alerts.status, alerts.json()[0].kind]).toEqual([200, "REQUEST_EXPIRED"]);
    expect(await code(flow.approve(b.id))).toBe("ALREADY_HANDLED");
    await tick();
    expect(emailsTo("rahim@example.com").length).toBe(1);
  });

  it("guests are reminded before the payment deadline and told when it passes", async () => {
    const b = await booking("2030-02-01", "2030-02-03");
    await flow.approve(b.id);
    outbox.emails.length = 0; // approve() itself sends nothing; the route does
    await tick();
    expect(emailsTo("rahim@example.com")).toEqual([]);
    await query("UPDATE bookings SET approved_at = now() - interval '5 hours', payment_expires_at = now() + interval '1 hour' WHERE id = $1", [b.id]);
    await tick();
    await tick();
    let subjects = emailsTo("rahim@example.com").map((m) => m.subject);
    expect(subjects.length).toBe(1);
    expect(subjects[0].startsWith("Reminder: payment")).toBe(true);
    await query("UPDATE bookings SET payment_expires_at = now() - interval '1 minute' WHERE id = $1", [b.id]);
    await tick();
    await tick();
    subjects = emailsTo("rahim@example.com").map((m) => m.subject);
    expect(subjects.length).toBe(2);
    expect(subjects[1].startsWith("Booking released")).toBe(true);
  });

  /** Put the stay's check-in (or check-out) moment `hours` from now, in Dhaka time. */
  async function moveStay(id: string, which: "in" | "out", hours: number) {
    const at = `(now() AT TIME ZONE 'Asia/Dhaka') + make_interval(hours => $2::int)`;
    if (which === "in") {
      await query(`UPDATE bookings SET check_in = (${at})::date, check_out = (${at})::date + 2 WHERE id = $1`, [id, hours]);
      await query(`UPDATE properties SET check_in_time = to_char(${at}, 'HH24:MI') WHERE id = (SELECT property_id FROM bookings WHERE id = $1)`, [id, hours]);
    } else {
      await query(`UPDATE bookings SET check_out = (${at})::date, check_in = (${at})::date - 2 WHERE id = $1`, [id, hours]);
      await query(`UPDATE properties SET check_out_time = to_char(${at}, 'HH24:MI') WHERE id = (SELECT property_id FROM bookings WHERE id = $1)`, [id, hours]);
    }
  }

  it("confirmed guests get arrival details once, 12 hours before check-in, with the private details", async () => {
    const b = await booking("2030-02-01", "2030-02-03");
    await query(
      `UPDATE properties SET address_line = 'House 36, Road 20, Sector 3', unit_details = 'Apartment AB3, 3rd floor (lift available)',
              access_instructions = 'Door lock code: 123456#', wifi_name = 'home', wifi_password = 'pass1234', maps_url = 'https://maps.app.goo.gl/abc'
        WHERE id = $1`, [b.property_id]);
    await query("UPDATE site_settings SET phone = '01572900848', whatsapp = '8801572900848' WHERE id = 1");
    await query("UPDATE bookings SET status = 'CONFIRMED' WHERE id = $1", [b.id]);
    const arrival = () => emailsTo("rahim@example.com").filter((m) => m.subject.startsWith("Check-in details for"));
    await moveStay(b.id, "in", 13);
    await tick();
    expect(arrival().length).toBe(0);
    await moveStay(b.id, "in", 11);
    await tick();
    await tick();
    expect(arrival().length).toBe(1);
    const t = arrival()[0].text;
    for (const x of ["House 36, Road 20, Sector 3", "Apartment AB3", "Door lock code: 123456#", "Wi-Fi name: home", "Wi-Fi password: pass1234",
      "https://maps.app.goo.gl/abc", "https://wa.me/8801572900848", "01572900848"]) expect(t).toContain(x);
    // The public apartment page never shows them.
    const slug = (await queryOne<{ slug: string }>("SELECT slug FROM properties WHERE id = $1", [b.property_id]))!.slug;
    const pub = JSON.stringify((await call("GET", `/api/properties/${slug}`, undefined, null, null)).json());
    for (const x of ["123456#", "pass1234", "AB3", "House 36"]) expect(pub).not.toContain(x);
  });

  it("the check-out reminder goes 12 hours before check-out, never before the arrival email, then the review 2 hours after", async () => {
    const b = await booking("2030-02-01", "2030-02-03");
    await query("UPDATE bookings SET status = 'CONFIRMED' WHERE id = $1", [b.id]);
    const subjects = () => emailsTo("rahim@example.com").map((m) => m.subject.split(" ")[0] + " " + m.subject.split(" ")[1]);
    const before = subjects().length;
    // Confirmed late: check-out is 11 hours away. Arrival details go now, the reminder waits an hour.
    await moveStay(b.id, "out", 11);
    await tick();
    await tick();
    expect(subjects().slice(before)).toEqual(["Check-in details"]);
    await query("UPDATE notification_outbox SET created_at = created_at - interval '61 minutes' WHERE dedupe_key LIKE 'checkin:%'");
    await tick();
    await tick();
    expect(subjects().slice(before)).toEqual(["Check-in details", "Check-out reminder"]);
    const reminder = emailsTo("rahim@example.com").find((m) => m.subject.startsWith("Check-out reminder"))!;
    expect(reminder.text).toContain("Before you leave");
    // Check-out was an hour ago: too soon for the review request.
    await moveStay(b.id, "out", -1);
    await tick();
    expect(subjects().slice(before).length).toBe(2);
    await moveStay(b.id, "out", -3);
    await tick();
    await tick();
    expect(subjects().slice(before)).toEqual(["Check-in details", "Check-out reminder", "How was"]);
    const review = emailsTo("rahim@example.com").find((m) => m.subject.startsWith("How was your stay"))!;
    expect(review.text).toContain(`/review/${b.reference}?t=`);
  });

  it("cancelled stays get no stay emails", async () => {
    const b = await booking("2030-02-01", "2030-02-03");
    await query("UPDATE bookings SET status = 'CANCELLED', cancelled_at = now() WHERE id = $1", [b.id]);
    await moveStay(b.id, "in", 2);
    await tick();
    await moveStay(b.id, "out", -3);
    await tick();
    expect(emailsTo("rahim@example.com").filter((m) => /^(Check-in details|Check-out reminder|How was)/.test(m.subject)).length).toBe(0);
  });

  it("guests are asked for a review once after checkout, and their review waits for the host", async () => {
    const host = await signIn("ADMIN", "host@example.com");
    const b = await booking("2030-02-01", "2030-02-03");
    await query("UPDATE bookings SET status = 'CONFIRMED', check_in = CURRENT_DATE - 4, check_out = CURRENT_DATE - 2 WHERE id = $1", [b.id]);
    await tick();
    await tick();
    const mails = emailsTo("rahim@example.com").filter((m) => m.subject.startsWith("How was your stay"));
    expect(mails.length).toBe(1);
    const t = mails[0].text.slice(mails[0].text.indexOf("?t=") + 3).split(/\s/)[0];
    const view = (token: string) => call("GET", `/api/review/${b.reference}`, undefined, null, null, { "x-review-token": token });
    expect((await view("wrong")).status).toBe(404);
    let r = await view(t);
    expect([r.status, r.json().guestFirstName, r.json().submitted]).toEqual([200, "Rahim", false]);
    r = await call("POST", `/api/review/${b.reference}`, { t, rating: 9, comment: "ok" });
    expect(Object.keys(r.json().errors).sort()).toEqual(["comment", "rating"]);
    r = await call("POST", `/api/review/${b.reference}`, { t, rating: 5, comment: "Lovely flat, very clean.", guestOrigin: "Dhaka" });
    expect([r.status, r.json().submitted]).toEqual([200, true]);
    expect((await call("POST", `/api/review/${b.reference}`, { t, rating: 4, comment: "Second try here" })).json().code).toBe("ALREADY_REVIEWED");
    const list = (await call("GET", "/api/admin/reviews", undefined, host)).json();
    expect([list[0].source, list[0].isPublished, list[0].bookingReference, list[0].guestName]).toEqual(["GUEST", false, b.reference, "Rahim"]);
    expect((await call("GET", "/api/reviews?all=1", undefined, null, null)).json().length).toBe(0);
    await tick();
    expect(emailsTo("rahim@example.com").filter((m) => m.subject.startsWith("How was your stay")).length).toBe(1);
  });

  it("an Airbnb reservation over a held booking raises one alert that can be resolved", async () => {
    const host = await signIn("ADMIN", "host@example.com");
    const b = await booking("2030-02-01", "2030-02-05");
    await flow.approve(b.id);
    await addExternalEvent(b.property_id, "2030-02-03", "2030-02-06");
    await tick();
    await tick();
    const list = (await call("GET", "/api/admin/alerts", undefined, host)).json();
    expect(list.length).toBe(1);
    expect(list[0].kind).toBe("AIRBNB_CLASH");
    expect((await call("GET", "/api/admin/counts", undefined, host)).json().openAlerts).toBe(1);
    let r = await call("POST", `/api/admin/alerts/${list[0].id}/resolve`, undefined, host);
    expect([r.status, r.json().resolvedBy]).toEqual([200, "host@example.com"]);
    r = await call("POST", `/api/admin/alerts/${list[0].id}/resolve`, undefined, host);
    expect([r.status, r.json().code]).toEqual([409, "ALREADY_HANDLED"]);
    expect((await call("GET", "/api/admin/alerts", undefined, host)).json().length).toBe(0);
    expect((await call("GET", "/api/admin/alerts?all=true", undefined, host)).json().length).toBe(1);
    await tick();
    expect((await call("GET", "/api/admin/counts", undefined, host)).json().openAlerts).toBe(0);
  });
});
