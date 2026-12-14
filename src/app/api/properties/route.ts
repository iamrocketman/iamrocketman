import { query, pool } from "@/server/db";
import { route } from "@/server/route";
import { PROPERTY_COLS, loadMedia, publicProperty, type PropertyRow } from "@/server/properties";
import { unavailableRanges } from "@/server/booking/availability";
import { parseDate } from "@/server/validate";
import { cached } from "@/server/cache";

const posInt = (v: string | null) => {
  const n = v === null ? NaN : Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};
const bool = (v: string | null) => (v === "true" ? true : v === "false" ? false : null);

// The plain list (no filters, no dates) is what the home and listing pages show: cache it.
const everyActive = cached("properties", () => list(new URLSearchParams()));

export const GET = route(async (req) => {
  const q = new URL(req.url).searchParams;
  return q.size === 0 ? everyActive() : list(q);
});

async function list(q: URLSearchParams) {
  const amenityKeys = (q.get("amenities") ?? "")
    .split(",")
    .map((a) => a.trim())
    .filter((a) => a && a.length <= 40)
    .slice(0, 10);
  const sort = q.get("sort") ?? "recommended";
  const limitRaw = Number(q.get("limit"));
  const limit = q.get("limit") !== null && Number.isFinite(limitRaw) ? Math.min(100, Math.max(1, Math.trunc(limitRaw))) : 60;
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
    [posInt(q.get("guests")), posInt(q.get("bedrooms")), bool(q.get("featured")), amenityKeys, sort, limit],
  );
  const a = parseDate(q.get("checkIn"));
  const b = parseDate(q.get("checkOut"));
  const dates = a && b && b > a ? [a, b] : null;
  const { images, amenities } = await loadMedia(rows.map((r) => r.id));
  const out = [];
  for (const r of rows) {
    const p = publicProperty(r, images.get(r.id) ?? [], amenities.get(r.id) ?? []);
    if (dates) p.availableForDates = (await unavailableRanges(r.id, dates[0], dates[1], pool())).length === 0;
    if (bool(q.get("availableOnly")) === true && p.availableForDates === false) continue;
    out.push(p);
  }
  return out;
}
