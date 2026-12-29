import "server-only";
import { query, queryOne, type Db, pool } from "./db";
import { ApiError } from "./errors";
import exportedPhotos from "./exported-photos.json";

export const PROPERTY_COLS =
  "id, slug, name, is_placeholder, status, summary, description, address_line, area, city, country, approx_location, latitude, longitude, bedrooms, beds, bathrooms, max_guests, size_sqft, nightly_price, cleaning_fee, currency, min_nights, max_nights, check_in_time, check_out_time, timezone, house_rules, sort_order, is_featured";

export type PropertyRow = {
  id: string; slug: string; name: string; is_placeholder: boolean; status: string; summary: string; description: string;
  address_line: string; area: string; city: string; country: string; approx_location: string;
  latitude: number | null; longitude: number | null; bedrooms: number; beds: number; bathrooms: number; max_guests: number;
  size_sqft: number | null; nightly_price: number; cleaning_fee: number; currency: string; min_nights: number; max_nights: number;
  check_in_time: string; check_out_time: string; timezone: string; house_rules: string[]; sort_order: number; is_featured: boolean;
};

/** Private arrival details (unit, door code or keys, Wi-Fi, map link): admin and confirmed guests' emails only. */
export const ARRIVAL_COLS = "unit_details, access_instructions, wifi_name, wifi_password, maps_url";
export type ArrivalRow = { unit_details: string; access_instructions: string; wifi_name: string; wifi_password: string; maps_url: string };
export const NO_ARRIVAL: ArrivalRow = { unit_details: "", access_instructions: "", wifi_name: "", wifi_password: "", maps_url: "" };

let arrivalColumns = false;
/** Whether migration 0011 (arrival details) has been applied; the code works, without those details, until it is. */
export async function arrivalReady(db: Db = pool()): Promise<boolean> {
  if (arrivalColumns) return true;
  const r = await queryOne<{ ok: number }>(
    "SELECT 1 AS ok FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'properties' AND column_name = 'maps_url'", [], db);
  return (arrivalColumns = !!r);
}

export type ImageDto = { id: string; url: string; alt: string; sortOrder: number };
export type AmenityDto = { id: string; key: string; name: string; icon: string; category: string };

const EXPORTED = new Set<string>(exportedPhotos);
/** The ready-made copy of a photo in public/photos (npm run photos:export), or null: read it from the database. */
export const staticPhoto = (id: string) => (EXPORTED.has(id.toLowerCase()) ? `/photos/${id.toLowerCase()}-1920.webp` : null);
export const imageUrl = (id: string) => staticPhoto(id) ?? `/api/images/${id}`;

/** Public property: the exact street address is NOT included (shared after confirmation). */
export function publicProperty(p: PropertyRow, images: ImageDto[], amenities: AmenityDto[]) {
  return {
    id: p.id, slug: p.slug, name: p.name, isPlaceholder: p.is_placeholder, summary: p.summary, description: p.description,
    area: p.area, city: p.city, approxLocation: p.approx_location, latitude: p.latitude, longitude: p.longitude,
    bedrooms: p.bedrooms, beds: p.beds, bathrooms: p.bathrooms, maxGuests: p.max_guests, sizeSqft: p.size_sqft,
    nightlyPrice: p.nightly_price, cleaningFee: p.cleaning_fee, currency: p.currency, minNights: p.min_nights, maxNights: p.max_nights,
    checkInTime: p.check_in_time, checkOutTime: p.check_out_time, houseRules: p.house_rules, isFeatured: p.is_featured,
    images, amenities,
  } as { availableForDates?: boolean } & Record<string, unknown>;
}

/** Images and amenities for a set of properties, grouped by property id. */
export async function loadMedia(ids: string[], db: Db = pool()) {
  const [imgs, ams] = await Promise.all([
    query<{ id: string; alt: string; sort_order: number; property_id: string }>(
      "SELECT id, alt, sort_order, property_id FROM property_images WHERE property_id = ANY($1) ORDER BY sort_order, created_at",
      [ids], db),
    query<AmenityDto & { property_id: string }>(
      `SELECT a.id, a.key, a.name, a.icon, a.category, pa.property_id FROM property_amenities pa JOIN amenities a ON a.id = pa.amenity_id
        WHERE pa.property_id = ANY($1) ORDER BY a.sort_order, a.name`,
      [ids], db),
  ]);
  const images = new Map<string, ImageDto[]>();
  for (const i of imgs) {
    const list = images.get(i.property_id) ?? [];
    list.push({ id: i.id, url: imageUrl(i.id), alt: i.alt, sortOrder: i.sort_order });
    images.set(i.property_id, list);
  }
  const amenities = new Map<string, AmenityDto[]>();
  for (const { property_id, ...a } of ams) {
    const list = amenities.get(property_id) ?? [];
    list.push(a);
    amenities.set(property_id, list);
  }
  return { images, amenities };
}

export async function activeProperty(slug: string, db: Db = pool()): Promise<PropertyRow> {
  const r = await queryOne<PropertyRow>(`SELECT ${PROPERTY_COLS} FROM properties WHERE slug = $1 AND status = 'ACTIVE'`, [slug], db);
  if (!r) throw ApiError.notFound("Property");
  return r;
}

export const REVIEW_SELECT = `SELECT r.id, r.guest_name AS "guestName", r.guest_origin AS "guestOrigin", r.rating, r.comment,
  p.name AS "propertyName", p.slug AS "propertySlug", r.source, r.created_at AS "createdAt"
  FROM reviews r LEFT JOIN properties p ON p.id = r.property_id`;
