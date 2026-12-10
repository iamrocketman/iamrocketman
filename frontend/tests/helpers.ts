import { randomUUID } from "node:crypto";
import { query, queryOne } from "@/server/db";
import { ApiError } from "@/server/errors";
import type { NewBooking } from "@/server/booking/service";

export async function makeProperty(o: Partial<{ minNights: number; maxGuests: number; nightlyPrice: number; cleaningFee: number }> = {}) {
  const tag = randomUUID().replaceAll("-", "");
  const r = await queryOne<{ id: string }>(
    `INSERT INTO properties (slug, name, nightly_price, cleaning_fee, min_nights, max_guests, ical_export_token)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [`test-${tag.slice(0, 8)}`, `Test ${tag.slice(0, 8)}`, o.nightlyPrice ?? 5000, o.cleaningFee ?? 1000, o.minNights ?? 1, o.maxGuests ?? 4, `tok${tag}`],
  );
  return r!.id;
}

export function stay(propertyId: string, checkIn: string, checkOut: string): NewBooking {
  return {
    propertyId, checkIn, checkOut, guests: 2, guestName: "Test Guest", guestEmail: "g@example.com", guestPhone: "+8801700000000",
    guestMessage: null, internalNotes: null, guestId: null, details: null,
  };
}

export async function addExternalEvent(propertyId: string, start: string, end: string) {
  const cal = await queryOne<{ id: string }>("INSERT INTO external_calendars (property_id, url) VALUES ($1, $2) RETURNING id", [
    propertyId, `https://example.com/${randomUUID()}.ics`,
  ]);
  await query("INSERT INTO external_calendar_events (calendar_id, property_id, uid, summary, start_date, end_date) VALUES ($1,$2,'abc','Reserved',$3,$4)", [
    cal!.id, propertyId, start, end,
  ]);
  return cal!.id;
}

/** The API error code of a rejected promise. */
export async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return e instanceof ApiError ? e.code : `OTHER: ${(e as Error).message}`;
  }
  return "NO_ERROR";
}

export const TEST_ID_PHOTO = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==";

/** Add the personal details a website booking request needs. */
export function withGuestDetails<T extends Record<string, unknown>>(body: T) {
  return {
    ...body, homeAddress: "House 5, Road 3, Dhanmondi, Dhaka", emergencyName: "Karim Uddin", emergencyPhone: "+8801811111111",
    otherAdults: ["Salma Begum"], idPhoto: TEST_ID_PHOTO, acceptTerms: true,
  } as T & Record<string, unknown>;
}
