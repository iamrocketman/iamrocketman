import { describe, expect, it } from "vitest";
import type { ErrorEvent } from "@sentry/nextjs";
import { cleanDeep, cleanText, cleanUrl } from "@/lib/scrub";
import { cleanEvent, sentryOptions } from "@/lib/sentry-options";
import { cleanProperties } from "@/lib/analytics";
import { generateReference } from "@/server/booking/service";

const TOKEN = "q7Zk2mXw9LrT4vB8nPcY1sHdJ6fGaE3uRo5tKiWx0Mz";
const SITE = "https://lakeviewstay.space";

describe("nothing private reaches Sentry or PostHog", () => {
  it("addresses lose their secrets and booking references", () => {
    expect(cleanUrl(`${SITE}/pay/LS-ABCD2345?t=${TOKEN}`)).toBe(`${SITE}/pay/[hidden]`);
    expect(cleanUrl(`/account/reset?token=${TOKEN}`)).toBe("/account/reset");
    expect(cleanUrl(`${SITE}/account/bookings/LS-ABCD2345#x`)).toBe(`${SITE}/account/bookings/[hidden]`);
    expect(cleanUrl(`/api/ical/${TOKEN}.ics`)).toBe("/api/ical/[hidden]");
    expect(cleanUrl("/account/login?next=%2Fpay%2FLS-ABCD2345%3Ft%3Dsecret")).toBe("/account/login");
    expect(cleanUrl(`${SITE}/properties/dollevera-sector-3?checkIn=2027-01-20&utm_source=instagram`)).toBe(`${SITE}/properties/dollevera-sector-3?utm_source=instagram`);
  });

  it("text loses contact details, references, files and connection strings", () => {
    const ref = generateReference();
    const out = cleanText(`GET /pay/${ref}?t=${TOKEN} by rahim.u+x@example.com (+880 1712-345678, 01572900848) ref ${ref} data:image/jpeg;base64,/9j/4AAQSk== postgres://u:p@h/db ${TOKEN}`);
    for (const secret of [ref, TOKEN, "rahim", "example.com", "1712", "01572900848", "9j", "u:p"]) expect(out).not.toContain(secret);
  });

  it("keeps what is needed to understand an error", () => {
    for (const s of ["relation \"booking_changes\" does not exist", "2027-01-20 to 2027-01-23", "Cannot read properties of undefined (reading 'nights')", "/properties/dollevera-sector-3", "48846fdf-69b3-446e-bcbd-92b4e8b8b859"])
      expect(cleanText(s)).toBe(s);
  });

  it("a Sentry event keeps no request data or visitor, wherever it came from", () => {
    const event = {
      type: undefined, event_id: "0123456789abcdef0123456789abcdef", server_name: "host",
      user: { ip_address: "203.0.113.9", email: "a@example.com" },
      request: { url: `${SITE}/pay/LS-ABCD2345?t=${TOKEN}`, method: "POST", data: { idPhoto: "x" }, cookies: { lakeviewstay_guest: "x" }, headers: { cookie: "x" }, query_string: `t=${TOKEN}` },
      exception: { values: [{ type: "Error", value: "no booking for a@example.com" }] },
      breadcrumbs: [{ category: "navigation", data: { from: `/pay/LS-ABCD2345?t=${TOKEN}`, to: "/" } }],
    } as unknown as ErrorEvent;
    const out = cleanEvent(event);
    expect(out.request).toEqual({ url: `${SITE}/pay/[hidden]`, method: "POST" });
    expect((out as ErrorEvent).event_id).toBe("0123456789abcdef0123456789abcdef");
    const text = JSON.stringify(out);
    for (const secret of [TOKEN, "ABCD2345", "example.com", "203.0.113.9", "lakeviewstay_guest", "idPhoto"]) expect(text).not.toContain(secret);
    expect(sentryOptions.dataCollection).toMatchObject({ httpBodies: [], cookies: false, userInfo: false, stackFrameVariables: false });
  });

  it("a PostHog event is cleaned but still reaches the right project", () => {
    const out = cleanProperties({ token: "phc_abcdefghijklmnopqrstuvwxyz0123456789ABCDEF", $current_url: `${SITE}/pay/LS-ABCD2345?t=${TOKEN}`, $referrer: `${SITE}/account/verify?token=${TOKEN}`, nights: 2 });
    expect(out).toEqual({ token: "phc_abcdefghijklmnopqrstuvwxyz0123456789ABCDEF", $current_url: `${SITE}/pay/[hidden]`, $referrer: `${SITE}/account/verify`, nights: 2 });
    expect(cleanDeep({ a: [{ b: "x@example.com" }] })).toEqual({ a: [{ b: "[email]" }] });
  });
});
