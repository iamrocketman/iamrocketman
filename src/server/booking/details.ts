import "server-only";
import type { Db } from "../db";
import { sniffImage } from "../images";
import { POLICY_SUMMARY } from "@/lib/policy";

/** What the guest ticks when booking (stored with each booking): house rules, damage and cancellation policy. */
export const TERMS_TEXT =
  "I confirm these details are true. I agree to the house rules, and I will pay for any damage to, or loss of, the apartment, its furniture or its contents during my stay. " +
  POLICY_SUMMARY;
export const MAX_ID_PHOTO_BYTES = 5 * 1024 * 1024;
export const KEEP_ID_DAYS_AFTER_STAY = 90;
export const KEEP_ID_DAYS_IF_CANCELLED = 30;

/** Personal details and ID photo. Never log these. */
export type GuestDetails = {
  homeAddress: string; emergencyName: string; emergencyPhone: string; otherAdults: string[];
  idPhoto: Buffer; idPhotoType: string;
};

/** Decode an uploaded ID photo (base64, optionally a data: URL) and check it really is an image. */
export function decodeIdPhoto(raw: string): { bytes: Buffer; type: string } | { error: string } {
  const i = raw.indexOf(";base64,");
  const b64 = (raw.startsWith("data:") && i >= 0 ? raw.slice(i + 8) : raw).trim();
  if (!b64) return { error: "Please add a photo of your NID, passport or driving licence" };
  if (b64.length > Math.floor(MAX_ID_PHOTO_BYTES / 3) * 4 + 8) return { error: "The ID photo is too large (max 5 MB)" };
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length % 4 === 1) return { error: "The ID photo could not be read. Please choose it again." };
  const bytes = Buffer.from(b64, "base64");
  if (bytes.length > MAX_ID_PHOTO_BYTES) return { error: "The ID photo is too large (max 5 MB)" };
  const type = sniffImage(bytes);
  if (!type) return { error: "The ID photo must be a JPEG, PNG or WebP image" };
  return { bytes, type };
}

export async function insertDetails(db: Db, bookingId: string, d: GuestDetails) {
  await db.query(
    `INSERT INTO booking_guest_details (booking_id, home_address, emergency_name, emergency_phone, other_adults, terms_text, id_photo, id_photo_type, id_photo_bytes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [bookingId, d.homeAddress, d.emergencyName, d.emergencyPhone, d.otherAdults, TERMS_TEXT, d.idPhoto, d.idPhotoType, d.idPhoto.length],
  );
}

/** Delete ID photos past their keep period. Returns how many were removed. */
export async function purgeOldIdPhotos(db: Db): Promise<number> {
  const r = await db.query(
    `UPDATE booking_guest_details d SET id_photo = NULL, id_photo_purged_at = now()
       FROM bookings b
      WHERE b.id = d.booking_id AND d.id_photo IS NOT NULL
        AND (   (b.status IN ('PENDING_APPROVAL','AWAITING_PAYMENT','PAYMENT_SUBMITTED','CONFIRMED','COMPLETED') AND b.check_out < CURRENT_DATE - $1::int)
             OR (b.status IN ('CANCELLED','REJECTED') AND COALESCE(b.cancelled_at, b.updated_at) < now() - make_interval(days => $2)))`,
    [KEEP_ID_DAYS_AFTER_STAY, KEEP_ID_DAYS_IF_CANCELLED],
  );
  return r.rowCount ?? 0;
}
