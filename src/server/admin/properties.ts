import "server-only";
import { query, queryOne, type Db } from "../db";
import { ApiError, Errors } from "../errors";
import { config } from "../env";
import { maskUrl } from "../calendar/fetch";
import { ARRIVAL_COLS, arrivalReady, loadMedia, NO_ARRIVAL, PROPERTY_COLS, type ArrivalRow, type PropertyRow } from "../properties";
import * as v from "../validate";

const camel = (k: string) => k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
/** All property columns in camelCase (the admin sees the exact address too). */
export const propertyDto = (p: PropertyRow) => Object.fromEntries(Object.entries(p).map(([k, x]) => [camel(k), x]));

export async function calendarsFor(pid: string) {
  const rows = await query<Record<string, unknown> & { url: string }>(
    `SELECT id, provider, name, url, is_active AS "isActive", last_sync_at AS "lastSyncAt", last_success_at AS "lastSuccessAt",
            last_error AS "lastError", last_event_count AS "lastEventCount"
       FROM external_calendars WHERE property_id = $1 ORDER BY created_at`, [pid]);
  return rows.map(({ url, ...c }) => ({ ...c, urlMasked: maskUrl(url) }));
}

export const exportUrl = (token: string) => `${config.publicApiUrl.replace(/\/+$/, "")}/api/ical/${token}.ics`;

export async function loadAdminProperty(id: string) {
  const extra = (await arrivalReady()) ? `, ${ARRIVAL_COLS}` : "";
  const p = await queryOne<PropertyRow & ArrivalRow & { ical_export_token: string; updated_at: Date }>(
    `SELECT ${PROPERTY_COLS}${extra}, ical_export_token, updated_at FROM properties WHERE id = $1`, [id]);
  if (!p) throw ApiError.notFound("Property");
  const { ical_export_token, ...row } = { ...NO_ARRIVAL, ...p };
  const { images, amenities } = await loadMedia([id]);
  return {
    ...propertyDto(row), images: images.get(id) ?? [], amenities: amenities.get(id) ?? [],
    calendars: await calendarsFor(id), icalExportUrl: exportUrl(ical_export_token),
  };
}

export type CleanProperty = {
  name: string; slug: string; status: string; isPlaceholder: boolean; isFeatured: boolean; summary: string; description: string;
  addressLine: string; approxLocation: string; area: string; city: string; latitude: number | null; longitude: number | null;
  bedrooms: number; beds: number; bathrooms: number; maxGuests: number; sizeSqft: number | null; nightlyPrice: number; cleaningFee: number;
  minNights: number; maxNights: number; checkInTime: string; checkOutTime: string; rules: string[]; sortOrder: number; amenityIds: string[] | null;
  /** Private arrival details; null = not sent, keep what is stored. */
  arrival: Arrival | null;
  /** The version the editor loaded (its updatedAt); a save from an older copy is refused. Null = not checked. */
  loadedAt: string | null;
};

export type Arrival = { unitDetails: string; accessInstructions: string; wifiName: string; wifiPassword: string; mapsUrl: string };
const ARRIVAL_KEYS = ["unitDetails", "accessInstructions", "wifiName", "wifiPassword", "mapsUrl"] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Parse (400 on wrong types, like serde) and validate (422) a property body. */
export function validateProperty(raw: unknown): CleanProperty {
  const b = (raw ?? {}) as Record<string, unknown>;
  const bad = (k: string) => ApiError.badRequest(`Invalid request body: missing or invalid field \`${k}\``);
  const s = (k: string) => { if (typeof b[k] !== "string") throw bad(k); return b[k] as string; };
  const bool = (k: string) => { if (typeof b[k] !== "boolean") throw bad(k); return b[k] as boolean; };
  const int = (k: string) => { if (typeof b[k] !== "number" || !Number.isInteger(b[k])) throw bad(k); return b[k] as number; };
  const optNum = (k: string, integer: boolean) => {
    const x = b[k];
    if (x === undefined || x === null) return null;
    if (typeof x !== "number" || (integer && !Number.isInteger(x))) throw bad(k);
    return x;
  };
  const name = s("name"), slugIn = s("slug"), status = s("status"), isPlaceholder = bool("isPlaceholder"), isFeatured = bool("isFeatured");
  const summary = s("summary"), description = s("description"), addressLine = s("addressLine"), approxLocation = s("approxLocation");
  const area = s("area"), city = s("city"), latitude = optNum("latitude", false), longitude = optNum("longitude", false);
  const nums = Object.fromEntries(["bedrooms", "beds", "bathrooms", "maxGuests", "nightlyPrice", "cleaningFee", "minNights", "maxNights", "sortOrder"].map((k) => [k, int(k)]));
  const sizeSqft = optNum("sizeSqft", true);
  const checkInTime = s("checkInTime"), checkOutTime = s("checkOutTime");
  if (!Array.isArray(b.houseRules) || b.houseRules.some((r) => typeof r !== "string")) throw bad("houseRules");
  let amenityIds: string[] | null = null;
  if (b.amenityIds !== undefined && b.amenityIds !== null) {
    if (!Array.isArray(b.amenityIds) || b.amenityIds.some((x) => typeof x !== "string" || !UUID.test(x))) throw bad("amenityIds");
    amenityIds = b.amenityIds as string[];
  }

  const e = new Errors();
  const out = {
    name: v.text(e, "name", name, 2, 120),
    slug: v.clean(slugIn).toLowerCase(),
  };
  const slugOk = out.slug.length >= 2 && out.slug.length <= 80 && out.slug.split("-").every((p) => /^[a-z0-9]+$/.test(p));
  if (!slugOk) e.add("slug", "Use lowercase letters, numbers and single hyphens");
  if (!["ACTIVE", "INACTIVE"].includes(status)) e.add("status", "Invalid status");
  const c = {
    summary: v.text(e, "summary", summary, 0, 300),
    description: v.text(e, "description", description, 0, 8000),
    addressLine: v.text(e, "addressLine", addressLine, 0, 300),
    approxLocation: v.text(e, "approxLocation", approxLocation, 0, 200),
    area: v.text(e, "area", area, 0, 100),
    city: v.text(e, "city", city, 0, 100),
  };
  if (latitude !== null && !(latitude >= -90 && latitude <= 90)) e.add("latitude", "Invalid latitude");
  if (longitude !== null && !(longitude >= -180 && longitude <= 180)) e.add("longitude", "Invalid longitude");
  for (const [f, lo, hi] of [["bedrooms", 0, 50], ["beds", 0, 50], ["bathrooms", 0, 50], ["maxGuests", 1, 50], ["minNights", 1, 365], ["maxNights", 1, 365], ["sortOrder", 0, 1000]] as const)
    v.intRange(e, f, nums[f], lo, hi);
  if (sizeSqft !== null && !(sizeSqft >= 50 && sizeSqft <= 100_000)) e.add("sizeSqft", "Enter the size in square feet (50–100,000), or leave it empty");
  if (nums.maxNights < nums.minNights) e.add("maxNights", "Maximum stay must be ≥ minimum stay");
  v.intRange(e, "nightlyPrice", nums.nightlyPrice, 0, 10_000_000);
  v.intRange(e, "cleaningFee", nums.cleaningFee, 0, 10_000_000);
  const timeOk = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
  if (!timeOk(checkInTime)) e.add("checkInTime", "Use HH:MM");
  if (!timeOk(checkOutTime)) e.add("checkOutTime", "Use HH:MM");
  const rules = (b.houseRules as string[]).map((r) => v.clean(r)).filter((r) => r).slice(0, 30);
  if (rules.some((r) => [...r].length > 300)) e.add("houseRules", "Each rule must be at most 300 characters");
  // Arrival details are optional: an older client that does not send them leaves them unchanged.
  let arrival: Arrival | null = null;
  if (ARRIVAL_KEYS.some((k) => b[k] !== undefined && b[k] !== null)) {
    const t = (k: (typeof ARRIVAL_KEYS)[number], max: number) => {
      const x = b[k] ?? "";
      if (typeof x !== "string") throw bad(k);
      return v.text(e, k, x.replace(/\r\n?/g, "\n").trim(), 0, max);
    };
    arrival = {
      unitDetails: t("unitDetails", 300), accessInstructions: t("accessInstructions", 1000),
      wifiName: t("wifiName", 100), wifiPassword: t("wifiPassword", 100), mapsUrl: t("mapsUrl", 500),
    };
    if (arrival.mapsUrl && !/^https:\/\/\S+$/.test(arrival.mapsUrl)) e.add("mapsUrl", "Paste the full link, starting with https://");
  }
  e.finish();
  return {
    ...out, ...c, status, isPlaceholder, isFeatured, latitude, longitude, sizeSqft, checkInTime, checkOutTime, rules, amenityIds, arrival,
    loadedAt: typeof b.updatedAt === "string" && !Number.isNaN(Date.parse(b.updatedAt)) ? b.updatedAt : null,
    bedrooms: nums.bedrooms, beds: nums.beds, bathrooms: nums.bathrooms, maxGuests: nums.maxGuests, nightlyPrice: nums.nightlyPrice,
    cleaningFee: nums.cleaningFee, minNights: nums.minNights, maxNights: nums.maxNights, sortOrder: nums.sortOrder,
  };
}

/** Store the private arrival details (no-op when none were sent, or before migration 0011). */
export async function saveArrival(db: Db, pid: string, a: Arrival | null) {
  if (!a || !(await arrivalReady(db))) return;
  await db.query(
    "UPDATE properties SET unit_details = $2, access_instructions = $3, wifi_name = $4, wifi_password = $5, maps_url = $6 WHERE id = $1",
    [pid, a.unitDetails, a.accessInstructions, a.wifiName, a.wifiPassword, a.mapsUrl]);
}

export async function setAmenities(db: Db, pid: string, ids: string[]) {
  await db.query("DELETE FROM property_amenities WHERE property_id = $1", [pid]);
  await db.query("INSERT INTO property_amenities (property_id, amenity_id) SELECT $1, a.id FROM amenities a WHERE a.id = ANY($2)", [pid, ids]);
}

export function slugConflict(e: unknown): unknown {
  if ((e as { code?: string })?.code === "23505") return new ApiError(409, "DUPLICATE", "That URL slug is already used by another property").withField("slug");
  return e;
}

export const SYNC_LIMIT = (uid: string) => [`sync:${uid}`, 30, 600, "Too many sync requests; please wait a few minutes."] as const;
