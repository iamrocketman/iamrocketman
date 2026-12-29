import "server-only";
import { query } from "./db";
import { ApiError } from "./errors";
import { cached, orSaved } from "./cache";
import { savedDetails } from "./snapshot";
import { activeProperty, loadMedia, publicProperty, REVIEW_SELECT } from "./properties";

async function details(slug: string) {
  const row = await activeProperty(slug);
  const [{ images, amenities }, reviews] = await Promise.all([
    loadMedia([row.id]),
    query(`${REVIEW_SELECT} WHERE r.is_published AND r.property_id = $1 ORDER BY r.created_at DESC LIMIT 500`, [row.id]),
  ]);
  return { property: publicProperty(row, images.get(row.id) ?? [], amenities.get(row.id) ?? []), reviews, id: row.id, timezone: row.timezone };
}

/** One apartment with its photos, amenities and reviews. Changes only in Admin, so it is cached. */
export async function propertyDetails(slug: string) {
  if (Buffer.byteLength(slug) > 100) throw ApiError.notFound("Property"); // real slugs are at most 80
  return orSaved<Awaited<ReturnType<typeof details>>>(cached(`property:${slug}`, () => details(slug))(), () => savedDetails(slug));
}
