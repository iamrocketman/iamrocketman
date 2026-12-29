import { query } from "@/server/db";
import { route } from "@/server/route";
import { PROPERTY_COLS, loadMedia, publicProperty, type PropertyRow } from "@/server/properties";
import { unavailableRanges } from "@/server/booking/availability";
import { parseDate } from "@/server/validate";
import { cached, orSaved } from "@/server/cache";
import { savedList } from "@/server/snapshot";
import { availabilityFor, PUBLIC_DAYS } from "@/server/booking/public";
import { addDays } from "@/server/dates";

const posInt = (v: string | null) => {
  const n = v === null ? NaN : Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};
const bool = (v: string | null) => (v === "true" ? true : v === "false" ? false : null);

export const GET = route(async (req) => {
  const q = new URL(req.url).searchParams;
  const found = await matching(q);
  const a = parseDate(q.get("checkIn"));
  const b = parseDate(q.get("checkOut"));
  if (!a || !b || b <= a) return found.map((x) => x.property);
  const free = await Promise.all(found.map((x) => isFree(x.property.id as string, x.timezone, a, b)));
  const onlyFree = bool(q.get("availableOnly")) === true;
  return found
    .map((x, i) => (free[i] === null ? x.property : { ...x.property, availableForDates: free[i] }))
    .filter((_, i) => !(onlyFree && free[i] === false));
});

/** Whether the dates are free, from the same dates the calendar shows; null when that cannot be known now. */
async function isFree(id: string, tz: string, a: string, b: string): Promise<boolean | null> {
  const d = await availabilityFor(id, tz);
  if (a >= d.today && b <= addDays(d.today, PUBLIC_DAYS)) return d.known ? !d.unavailable.some((r) => r.start < b && a < r.end) : null;
  return unavailableRanges(id, a, b).then((r) => r.length === 0, () => null); // outside the public calendar
}

/** Apartments matching the filters (not the dates). Cached: they change only in Admin. */
function matching(q: URLSearchParams) {
  const amenityKeys = (q.get("amenities") ?? "")
    .split(",")
    .map((a) => a.trim())
    .filter((a) => a && a.length <= 40)
    .slice(0, 10);
  const sort = ["price-asc", "price-desc", "guests"].find((x) => x === q.get("sort")) ?? "recommended";
  const limitRaw = Number(q.get("limit"));
  const limit = q.get("limit") !== null && Number.isFinite(limitRaw) ? Math.min(100, Math.max(1, Math.trunc(limitRaw))) : 60;
  const args = [posInt(q.get("guests")), posInt(q.get("bedrooms")), bool(q.get("featured")), amenityKeys, sort, limit] as const;
  return orSaved(cached(`properties:${JSON.stringify(args)}`, () => list([...args]))(), () => savedList(...args));
}

async function list(args: unknown[]) {
  const rows = await query<PropertyRow>(
    `SELECT ${PROPERTY_COLS} FROM properties p
      WHERE status = 'ACTIVE'
        AND ($1::int IS NULL OR max_guests >= $1)
        AND ($2::int IS NULL OR bedrooms >= $2)
        AND ($3::bool IS NULL OR NOT $3 OR is_featured)
        AND (cardinality($4::text[]) = 0 OR (
             SELECT count(*) FROM property_amenities pa JOIN amenities a ON a.id = pa.amenity_id
              WHERE pa.property_id = p.id AND a.key = ANY($4)) = cardinality($4::text[]))
      ORDER BY CASE WHEN $5 = 'price-asc' THEN nightly_price END ASC,
               CASE WHEN $5 = 'price-desc' THEN nightly_price END DESC,
               CASE WHEN $5 = 'guests' THEN max_guests END DESC,
               is_featured DESC, sort_order, created_at
      LIMIT $6`,
    args,
  );
  const { images, amenities } = await loadMedia(rows.map((r) => r.id));
  return rows.map((r) => ({ timezone: r.timezone, property: publicProperty(r, images.get(r.id) ?? [], amenities.get(r.id) ?? []) }));
}
