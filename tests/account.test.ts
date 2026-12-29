import { describe, expect, it } from "vitest";
import { query, queryOne } from "@/server/db";
import { addDays } from "@/server/dates";
import { makeProperty } from "./helpers";
import { call, emailTo, freshDatabasePerTest, outbox, tokenFromEmail } from "./http";

// guest accounts end to end, and the isolation rules.

freshDatabasePerTest();

let numbers = 0;
const newPhone = () => `017${String(++numbers).padStart(8, "0")}`;

async function signupAndVerify(email: string, phone = newPhone()) {
  const r = await call("POST", "/api/account/signup", { name: "Guest Person", email, phone, password: "a-good-password" });
  expect(r.status, r.text).toBe(202);
  const token = tokenFromEmail(email.toLowerCase(), "Confirm");
  const v = await call("POST", "/api/account/verify", { token, password: "a-good-password" });
  expect(v.status, v.text).toBe(200);
  return v.cookie();
}

async function insertBooking(p: string, reference: string, email: string, status: string, ci: string, co: string) {
  await query(
    `INSERT INTO bookings (reference, property_id, check_in, check_out, nights, guests, guest_name, guest_email, guest_phone,
                           nightly_rate, subtotal, cleaning_fee, total_amount, deposit_amount, status, confirmed_at)
     VALUES ($1,$2,$3::date,$4::date,$4::date - $3::date,2,'Seeded','' || $5,'+8801700000000',5000,5000,1000,6000,6000,$6::text,
             CASE WHEN $6::text = 'CONFIRMED' THEN now() END)`,
    [reference, p, ci, co, email, status]);
}

describe("guest accounts", () => {
  it("signup, verify, login and logout", async () => {
    let r = await call("POST", "/api/account/signup", { name: "A", email: "nope", password: "short" });
    expect(r.status).toBe(422);
    expect(Object.keys(r.json().errors).sort()).toEqual(["email", "name", "password", "phone"]);
    r = await call("POST", "/api/account/signup", { name: "Rahim Uddin", email: "Rahim@Example.com", phone: "+880 1712-345678", password: "a-good-password" });
    expect(r.status).toBe(202);
    // cannot sign in before confirming the email
    r = await call("POST", "/api/account/login", { email: "rahim@example.com", password: "a-good-password" });
    expect([r.status, r.json().code]).toEqual([403, "EMAIL_NOT_VERIFIED"]);
    // wrong password says nothing about verification
    expect((await call("POST", "/api/account/login", { email: "rahim@example.com", password: "wrong-password" })).status).toBe(401);
    // resend replaces the link: the first one stops working
    const first = tokenFromEmail("rahim@example.com", "Confirm");
    outbox.emails.length = 0;
    expect((await call("POST", "/api/account/resend", { email: "rahim@example.com" })).status).toBe(202);
    const second = tokenFromEmail("rahim@example.com", "Confirm");
    expect(second).not.toBe(first);
    expect((await call("POST", "/api/account/verify", { token: first, password: "a-good-password" })).status).toBe(400);
    // the link alone isn't enough, and a wrong password doesn't use it up
    r = await call("POST", "/api/account/verify", { token: second, password: "not-the-password" });
    expect(r.status).toBe(401);
    expect(r.headers.get("set-cookie")).toBeNull();
    r = await call("POST", "/api/account/verify", { token: second, password: "a-good-password" });
    expect(r.status).toBe(200);
    expect([r.json().email, r.json().phone]).toEqual(["rahim@example.com", "+8801712345678"]);
    expect(emailTo("rahim@example.com", "Welcome to Lakeview Stay").text).toContain("/properties");
    // single use
    expect((await call("POST", "/api/account/verify", { token: second, password: "a-good-password" })).status).toBe(400);
    r = await call("POST", "/api/account/login", { email: "RAHIM@example.com", password: "a-good-password" });
    expect(r.status, r.text).toBe(200);
    const cookie = r.cookie();
    expect(cookie.startsWith("lakeviewstay_guest=")).toBe(true);
    const me = await call("GET", "/api/account/me", undefined, cookie);
    expect(me.status).toBe(200);
    expect(me.headers.get("cache-control")).toBe("no-store");
    r = await call("PATCH", "/api/account/me", { name: "Rahim U.", phone: "" }, cookie);
    expect(Object.keys(r.json().errors)).toEqual(["phone"]);
    r = await call("PATCH", "/api/account/me", { name: "Rahim U.", phone: "01712345678" }, cookie);
    expect(r.json().name).toBe("Rahim U.");
    // signing up again with a verified address sends a reminder, not a new account
    outbox.emails.length = 0;
    expect((await call("POST", "/api/account/signup", { name: "Someone", email: "rahim@example.com", phone: newPhone(), password: "another-password" })).status).toBe(202);
    expect(emailTo("rahim@example.com", "Your Lakeview Stay account").text).not.toContain("token=");
    expect((await call("POST", "/api/account/login", { email: "rahim@example.com", password: "a-good-password" })).status).toBe(200);
    expect((await call("POST", "/api/account/logout", undefined, cookie)).status).toBe(204);
    expect((await call("GET", "/api/account/me", undefined, cookie)).status).toBe(401);
  });

  it("a guest session is not an admin session, and cross-site is blocked", async () => {
    const cookie = await signupAndVerify("guest@example.com");
    expect((await call("GET", "/api/admin/dashboard", undefined, cookie)).status).toBe(401);
    expect((await call("GET", "/api/admin/dashboard", undefined, cookie.replace("lakeviewstay_guest=", "lakeviewstay_session="))).status).toBe(401);
    const r = await call("POST", "/api/account/login", { email: "guest@example.com", password: "a-good-password" }, null, "https://evil.example");
    expect(r.status).toBe(403);
  });

  it("an unverified signup with someone else's email sees nothing", async () => {
    const p = await makeProperty();
    await insertBooking(p, "LS-VICTIM01", "victim@example.com", "CONFIRMED", "2031-03-01", "2031-03-04");
    expect((await call("POST", "/api/account/signup", { name: "Attacker", email: "victim@example.com", phone: newPhone(), password: "attacker-password" })).status).toBe(202);
    const r = await call("POST", "/api/account/login", { email: "victim@example.com", password: "attacker-password" });
    expect(r.status).toBe(403);
    expect(r.headers.get("set-cookie")).toBeNull();
    expect((await call("GET", "/api/account/bookings")).status).toBe(401);
  });

  it("a pre-registered email cannot be taken over when the owner clicks the link", async () => {
    const p = await makeProperty();
    await insertBooking(p, "LS-VICTIM02", "victim@example.com", "CONFIRMED", "2031-03-01", "2031-03-04");
    expect((await call("POST", "/api/account/signup", { name: "Attacker", email: "victim@example.com", phone: newPhone(), password: "attacker-password" })).status).toBe(202);
    const token = tokenFromEmail("victim@example.com", "Confirm");
    for (const pw of ["victim-guesses-this", ""]) expect((await call("POST", "/api/account/verify", { token, password: pw })).status).toBe(401);
    expect((await queryOne<{ v: boolean }>("SELECT email_verified_at IS NOT NULL AS v FROM guests WHERE email = 'victim@example.com'"))!.v).toBe(false);
    expect((await call("POST", "/api/account/login", { email: "victim@example.com", password: "attacker-password" })).status).toBe(403);
    // the victim takes the address back with "forgot password"
    await call("POST", "/api/account/forgot", { email: "victim@example.com" });
    const reset = tokenFromEmail("victim@example.com", "Reset");
    const r = await call("POST", "/api/account/reset", { token: reset, password: "the-victims-password" });
    expect(r.status).toBe(200);
    const list = (await call("GET", "/api/account/bookings", undefined, r.cookie())).json();
    expect(list[0].reference).toBe("LS-VICTIM02");
    expect((await call("POST", "/api/account/login", { email: "victim@example.com", password: "attacker-password" })).status).toBe(401);
    expect((await call("POST", "/api/account/verify", { token, password: "attacker-password" })).status).not.toBe(200);
  });

  it("own bookings, details and cancel rules", async () => {
    const p = await makeProperty();
    await query("UPDATE properties SET address_line = 'House 1, Road 1A', approx_location = 'Sector 10, Uttara', latitude = 23.8, longitude = 90.3, house_rules = '{No smoking}' WHERE id = $1", [p]);
    await insertBooking(p, "LS-AAAAPEND", "anna@example.com", "PENDING_APPROVAL", "2031-05-01", "2031-05-03");
    await insertBooking(p, "LS-AAAACONF", "anna@example.com", "CONFIRMED", "2031-06-01", "2031-06-03");
    await insertBooking(p, "LS-BBBBPEND", "bob@example.com", "PENDING_APPROVAL", "2031-07-01", "2031-07-03");
    const anna = await signupAndVerify("anna@example.com");
    const bob = await signupAndVerify("bob@example.com");
    expect((await call("GET", "/api/account/bookings", undefined, anna)).json().map((b: { reference: string }) => b.reference)).toEqual(["LS-AAAAPEND", "LS-AAAACONF"]);
    // exact address only once confirmed; never internal notes
    const pend = (await call("GET", "/api/account/bookings/ls-aaaapend", undefined, anna)).json();
    expect(pend.location).toBe("Sector 10, Uttara");
    expect([pend.address, pend.latitude]).toEqual([null, null]);
    expect(pend.addressAfterConfirmation).toBe(true);
    expect(pend.houseRules).toEqual(["No smoking"]);
    expect(pend).not.toHaveProperty("internalNotes");
    const conf = (await call("GET", "/api/account/bookings/LS-AAAACONF", undefined, anna)).json();
    expect([conf.address, conf.latitude]).toEqual(["House 1, Road 1A", 23.8]);
    // Bob can't see or cancel Anna's bookings, and vice versa
    expect((await call("GET", "/api/account/bookings/LS-AAAAPEND", undefined, bob)).status).toBe(404);
    expect((await call("POST", "/api/account/bookings/LS-AAAAPEND/cancel", undefined, bob)).status).toBe(404);
    expect((await call("POST", "/api/account/bookings/LS-BBBBPEND/cancel", undefined, anna)).status).toBe(404);
    expect((await queryOne<{ status: string }>("SELECT status FROM bookings WHERE reference = 'LS-AAAAPEND'"))!.status).toBe("PENDING_APPROVAL");
    // once approved, the owner can open the payment page from their account; others cannot
    await query("UPDATE bookings SET status = 'AWAITING_PAYMENT', payment_expires_at = now() + interval '6 hours' WHERE reference = 'LS-AAAAPEND'");
    const pay = await call("GET", "/api/pay/LS-AAAAPEND", undefined, anna);
    expect(pay.status, pay.text).toBe(200);
    expect(pay.json().status).toBe("AWAITING_PAYMENT");
    expect((await call("GET", "/api/pay/LS-AAAAPEND", undefined, bob)).status).toBe(404);
    expect((await call("GET", "/api/pay/LS-AAAAPEND")).status).toBe(404);
    // pending requests can be withdrawn once; confirmed ones are cancelled under the refund policy (tests/changes.test.ts)
    const r = await call("POST", "/api/account/bookings/LS-AAAAPEND/cancel", undefined, anna);
    expect(r.status, r.text).toBe(200);
    expect(r.json().status).toBe("CANCELLED");
    expect((await call("POST", "/api/account/bookings/LS-AAAAPEND/cancel", undefined, anna)).status).toBe(409);
    expect((await queryOne<{ n: number }>("SELECT count(*)::int AS n FROM audit_logs WHERE action = 'booking.cancelled_by_guest'"))!.n).toBe(1);
  });

  it("a signed-in booking request is linked to the account", async () => {
    const p = await makeProperty();
    const cookie = await signupAndVerify("linked@example.com");
    const today = "2030-01-10";
    const r = await call("POST", "/api/bookings", {
      propertyId: p, checkIn: addDays(today, 20), checkOut: addDays(today, 22), guests: 2, guestName: "Linked Guest",
      guestEmail: "typo@exmaple.com", guestPhone: "+8801712345678",
      homeAddress: "House 5, Road 3, Dhanmondi, Dhaka", emergencyName: "Karim Uddin", emergencyPhone: "+8801811111111",
      otherAdults: ["Salma Begum"], idPhoto: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==", acceptTerms: true,
    }, cookie);
    expect(r.status, r.text).toBe(201);
    const reference = r.json().reference;
    const row = (await queryOne<{ guest_email: string; linked: boolean }>("SELECT guest_email, guest_id IS NOT NULL AS linked FROM bookings WHERE reference = $1", [reference]))!;
    expect([row.guest_email, row.linked]).toEqual(["linked@example.com", true]);
    expect((await call("GET", "/api/account/bookings", undefined, cookie)).json()[0].reference).toBe(reference);
    // ID photo and emergency details stay admin-only, even for the guest's own account
    const det = await call("GET", `/api/account/bookings/${reference}`, undefined, cookie);
    expect(det.status).toBe(200);
    expect(det.text).not.toContain("Karim");
    expect(det.text).not.toContain("base64");
  });

  it("a password reset signs out everywhere", async () => {
    const old = await signupAndVerify("reset@example.com");
    const unknown = await call("POST", "/api/account/forgot", { email: "nobody@example.com" });
    const known = await call("POST", "/api/account/forgot", { email: "reset@example.com" });
    expect([unknown.status, unknown.json()]).toEqual([known.status, known.json()]);
    const token = tokenFromEmail("reset@example.com", "Reset");
    expect((await call("POST", "/api/account/reset", { token, password: "short" })).status).toBe(422);
    const r = await call("POST", "/api/account/reset", { token, password: "a-brand-new-password" });
    expect(r.status, r.text).toBe(200);
    expect((await call("GET", "/api/account/me", undefined, old)).status).toBe(401);
    expect((await call("GET", "/api/account/me", undefined, r.cookie())).status).toBe(200);
    expect((await call("POST", "/api/account/reset", { token, password: "another-new-password" })).status).toBe(400);
    expect((await call("POST", "/api/account/login", { email: "reset@example.com", password: "a-good-password" })).status).toBe(401);
    expect((await call("POST", "/api/account/login", { email: "reset@example.com", password: "a-brand-new-password" })).status).toBe(200);
  });

  const signup = (email: string, phone: string) => call("POST", "/api/account/signup", { name: "Guest Person", email, phone, password: "a-good-password" });
  const accounts = async () => (await query<{ email: string }>("SELECT email FROM guests WHERE email_verified_at IS NOT NULL ORDER BY email")).map((g) => g.email);

  it("a phone number has one account, however it is typed", async () => {
    await signupAndVerify("first@example.com", "+880 1712-345678");
    const fresh = await signup("fresh@example.com", "01899999999");
    for (const [i, same] of ["01712345678", "8801712345678", "+8801712 345 678"].entries()) {
      const r = await signup(`again${i}@example.com`, same);
      // the page never tells whose number is registered; the email does, without a link to confirm
      expect([r.status, r.json()]).toEqual([fresh.status, fresh.json()]);
      const m = emailTo(`again${i}@example.com`, "Your phone number already has an account").text;
      expect(m).toContain("/account/login");
      expect(m).not.toMatch(/token=|first@example/);
    }
    expect((await queryOne<{ n: number }>("SELECT count(*)::int AS n FROM guests WHERE email LIKE 'again%'"))!.n).toBe(0);
  });

  it("an unconfirmed sign-up doesn't block a number, and the first to confirm keeps it", async () => {
    await signup("one@example.com", "01712345678");
    await signup("two@example.com", "01712345678");
    const verify = (email: string) => call("POST", "/api/account/verify", { token: tokenFromEmail(email, "Confirm"), password: "a-good-password" });
    const both = await Promise.all([verify("one@example.com"), verify("two@example.com")]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(both.find((r) => r.status === 409)!.json().code).toBe("PHONE_IN_USE");
    expect(await accounts()).toHaveLength(1);
    // a password reset still gives the owner of the other address their account, without the number
    const other = (await accounts())[0] === "one@example.com" ? "two@example.com" : "one@example.com";
    await call("POST", "/api/account/forgot", { email: other });
    const r = await call("POST", "/api/account/reset", { token: tokenFromEmail(other, "Reset"), password: "a-brand-new-password" });
    expect([r.status, r.json().phone]).toEqual([200, ""]);
  });

  it("an account can't be moved to somebody else's number", async () => {
    await signupAndVerify("first@example.com", "01712345678");
    const cookie = await signupAndVerify("second@example.com", "01812345678");
    const change = (phone: string) => call("PATCH", "/api/account/me", { name: "Guest Person", phone }, cookie);
    const r = await change("+8801712345678");
    expect([r.status, r.json().code, r.json().field]).toEqual([409, "PHONE_IN_USE", "phone"]);
    expect((await change("+880 1812 345678")).status).toBe(200); // its own number, typed another way
    expect((await change("01912345678")).status).toBe(200);
  });

  it("typing someone's phone number never shows their bookings", async () => {
    const p = await makeProperty();
    await insertBooking(p, "LS-VICTIM03", "victim@example.com", "CONFIRMED", "2031-03-01", "2031-03-04"); // phone +8801700000000
    const cookie = await signupAndVerify("curious@example.com", "01700000000");
    expect((await call("GET", "/api/account/bookings", undefined, cookie)).json()).toEqual([]);
    expect((await call("GET", "/api/account/bookings/LS-VICTIM03", undefined, cookie)).status).toBe(404);
  });
});
