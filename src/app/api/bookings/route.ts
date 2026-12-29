import { queryOne } from "@/server/db";
import { ApiError, Errors } from "@/server/errors";
import { body, json, route, later } from "@/server/route";
import { audit, clientIp, enforce } from "@/server/security";
import { clean, date, email, intRange, optText, phone, text } from "@/server/validate";
import { optionalGuest, phoneKey } from "@/server/guest";
import { decodeIdPhoto } from "@/server/booking/details";
import { createBooking } from "@/server/booking/service";
import { parseHoldKey } from "@/server/booking/holds";
import { unavailableRanges } from "@/server/booking/availability";
import { addDays, todayIn } from "@/server/dates";
import { refreshStale } from "@/server/calendar/sync";
import { bookingRequested } from "@/server/notify/templates";
import { scheduleTick } from "@/server/reminders";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Body = {
  propertyId: string; checkIn: string; checkOut: string; guests: number; guestName: string; guestEmail: string; guestPhone: string;
  guestMessage?: string | null; homeAddress?: string; emergencyName?: string; emergencyPhone?: string; otherAdults?: string[];
  idPhoto?: string; acceptTerms?: boolean; website?: string | null; holdKey?: string | null;
};

function shape(b: unknown): Body {
  const o = (b ?? {}) as Record<string, unknown>;
  const bad = (f: string) => ApiError.badRequest(`Invalid request body: missing or invalid field \`${f}\``);
  for (const f of ["propertyId", "checkIn", "checkOut", "guestName", "guestEmail", "guestPhone"]) if (typeof o[f] !== "string") throw bad(f);
  if (!UUID.test(o.propertyId as string)) throw bad("propertyId");
  if (!Number.isInteger(o.guests) || Math.abs(o.guests as number) > 2 ** 31) throw bad("guests");
  for (const f of ["guestMessage", "website", "holdKey"]) if (o[f] !== undefined && o[f] !== null && typeof o[f] !== "string") throw bad(f);
  for (const f of ["homeAddress", "emergencyName", "emergencyPhone", "idPhoto"]) if (o[f] !== undefined && typeof o[f] !== "string") throw bad(f);
  if (o.otherAdults !== undefined && !(Array.isArray(o.otherAdults) && o.otherAdults.every((x) => typeof x === "string"))) throw bad("otherAdults");
  if (o.acceptTerms !== undefined && typeof o.acceptTerms !== "boolean") throw bad("acceptTerms");
  return o as unknown as Body;
}

/** Submit a booking request (PENDING until an administrator approves). */
export const POST = route(async (req) => {
  // Big enough for a 5 MB ID photo as base64 plus the form.
  const b = shape(await body(req, 7 * 1024 * 1024 + 64 * 1024));
  const ip = clientIp(req.headers);
  if (ip) await enforce(`booking:ip:${ip}`, 6, 600, "Too many requests from your network. Please wait a few minutes and try again.");
  const account = await optionalGuest(req);

  const e = new Errors();
  const checkIn = date(e, "checkIn", b.checkIn);
  const checkOut = date(e, "checkOut", b.checkOut);
  if (checkIn && checkOut && checkOut <= checkIn) e.add("checkOut", "Check-out must be after check-in");
  intRange(e, "guests", b.guests, 1, 50);
  const guestName = text(e, "guestName", b.guestName, 2, 120);
  // Signed-in guests book under their verified account email, so it shows in their account.
  const guestEmail = account ? account.email : email(e, "guestEmail", b.guestEmail);
  const guestPhone = phone(e, "guestPhone", b.guestPhone);
  const guestMessage = optText(e, "guestMessage", b.guestMessage, 2000);
  const homeAddress = text(e, "homeAddress", b.homeAddress ?? "", 8, 300);
  const emergencyName = text(e, "emergencyName", b.emergencyName ?? "", 2, 120);
  const emergencyPhone = phone(e, "emergencyPhone", b.emergencyPhone ?? "");
  const rawAdults = b.otherAdults ?? [];
  if (rawAdults.length > 49) e.add("otherAdults", "Too many names");
  const otherAdults: string[] = [];
  rawAdults.slice(0, 49).forEach((raw, i) => {
    const n = clean(raw);
    if (!n) return;
    const len = [...n].length;
    if (len < 2 || len > 120) e.add(`otherAdults.${i}`, "Enter a full name (2–120 characters)");
    otherAdults.push(n);
  });
  if (otherAdults.length > b.guests - 1) e.add("otherAdults", "More names than guests");
  if (!b.acceptTerms) e.add("acceptTerms", "Please read and accept the house rules, damage and cancellation policy");
  if (b.website) throw ApiError.badRequest("Invalid submission");
  // Decode the photo only once everything cheap has passed.
  let photo: { bytes: Buffer; type: string } | null = null;
  if (e.isEmpty()) {
    const r = decodeIdPhoto(b.idPhoto ?? "");
    if ("error" in r) e.add("idPhoto", r.error);
    else photo = r;
  } else if (!(b.idPhoto ?? "").trim()) e.add("idPhoto", "Please add a photo of your NID, passport or driving licence");
  e.finish();
  await enforce(`booking:email:${guestEmail}`, 5, 3600, "You've sent several requests recently. We'll be in touch — or contact us directly.");
  await enforce(`booking:phone:${phoneKey(guestPhone)}`, 5, 3600, "You've sent several requests recently. We'll be in touch — or contact us directly.");

  // Pull the latest Airbnb calendar if our copy is stale (bounded wait, best effort).
  await refreshStale(b.propertyId, 30 * 60, 6000);

  let booking;
  try {
    booking = await createBooking(
      {
        propertyId: b.propertyId, checkIn: checkIn!, checkOut: checkOut!, guests: b.guests, guestName, guestEmail, guestPhone, guestMessage,
        internalNotes: null, guestId: account?.id ?? null,
        details: photo && { homeAddress, emergencyName, emergencyPhone, otherAdults, idPhoto: photo.bytes, idPhotoType: photo.type },
        holdKey: parseHoldKey(b.holdKey),
      },
      "WEBSITE",
      false,
    );
  } catch (err) {
    if (err instanceof ApiError && err.code === "DATES_UNAVAILABLE") {
      // Give the client fresh availability so the calendar can update.
      const { timezone } = (await queryOne<{ timezone: string }>("SELECT timezone FROM properties WHERE id = $1", [b.propertyId]))!;
      const today = todayIn(timezone);
      const fresh = await unavailableRanges(b.propertyId, today, addDays(today, 400));
      throw new ApiError(409, "DATES_UNAVAILABLE", "Sorry, some of those dates are no longer available. Please choose different dates.")
        .withField("checkIn").withData({ unavailable: fresh });
    }
    throw err;
  }
  await audit(null, "booking.requested", "Booking", booking.id, { reference: booking.reference }, ip);
  later(() => bookingRequested(booking));
  scheduleTick();
  return json(
    {
      reference: booking.reference, status: booking.status, checkIn: booking.check_in, checkOut: booking.check_out, nights: booking.nights,
      guests: booking.guests, totalAmount: booking.total_amount, currency: booking.currency, depositAmount: booking.deposit_amount,
      balanceAmount: booking.balance_amount,
    },
    { status: 201 },
  );
});
