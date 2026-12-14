import { query } from "@/server/db";
import { route } from "@/server/route";
import { ApiError } from "@/server/errors";
import { activeProperty, loadMedia, publicProperty, REVIEW_SELECT } from "@/server/properties";
import { availabilityFor } from "@/server/booking/public";
import { cached } from "@/server/cache";

/** The apartment, its photos, amenities and reviews change only in Admin, so they are cached; availability is always live. */
async function details(slug: string) {
  const row = await activeProperty(slug);
  const [{ images, amenities }, reviews] = await Promise.all([
    loadMedia([row.id]),
    query(`${REVIEW_SELECT} WHERE r.is_published AND r.property_id = $1 ORDER BY r.created_at DESC LIMIT 12`, [row.id]),
  ]);
  return { property: publicProperty(row, images.get(row.id) ?? [], amenities.get(row.id) ?? []), reviews, id: row.id, timezone: row.timezone };
}

export const GET = route<{ slug: string }>(async (_req, { slug }) => {
  if (Buffer.byteLength(slug) > 100) throw ApiError.notFound("Property"); // real slugs are at most 80
  const d = await cached(`property:${slug}`, () => details(slug))();
  const availability = await availabilityFor(d.id, d.timezone, 400);
  return { ...d.property, reviews: d.reviews, availability };
});
