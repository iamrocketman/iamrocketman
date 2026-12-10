import { query } from "@/server/db";
import { route } from "@/server/route";
import { activeProperty, loadMedia, publicProperty, REVIEW_SELECT } from "@/server/properties";
import { availabilityFor } from "@/server/booking/public";

export const GET = route<{ slug: string }>(async (_req, { slug }) => {
  const row = await activeProperty(slug);
  const [{ images, amenities }, reviews, availability] = await Promise.all([
    loadMedia([row.id]),
    query(`${REVIEW_SELECT} WHERE r.is_published AND r.property_id = $1 ORDER BY r.created_at DESC LIMIT 12`, [row.id]),
    availabilityFor(row.id, row.timezone, 400),
  ]);
  return { ...publicProperty(row, images.get(row.id) ?? [], amenities.get(row.id) ?? []), reviews, availability };
});
