import "server-only";
import data from "./snapshot.json";
import { imageUrl } from "./properties";
import { DEFAULT_TZ } from "./dates";

// The public catalogue as saved by `npm run snapshot`. Used only when the database is unreachable
// and nothing is cached. A booking always re-reads the price from the database.
type Saved = (typeof data.properties)[number];
const property = (p: Saved) => ({ ...p, images: p.images.map((i) => ({ ...i, url: imageUrl(i.id) })) }) as { availableForDates?: boolean } & Record<string, unknown>;

export const savedSettings = () => data.settings;
export const savedAmenities = () => data.amenities;
export const savedReviews = (limit: number) => data.reviews.slice(0, limit);

/** Same filters and order as the SQL in api/properties; `null` = no filter. */
export function savedList(guests: number | null, bedrooms: number | null, featured: boolean | null, amenities: string[], sort: string, limit: number) {
  const rows = data.properties.filter(
    (p) => p.maxGuests >= (guests ?? 0) && p.bedrooms >= (bedrooms ?? 0) && (!featured || p.isFeatured) && amenities.every((k) => p.amenities.some((a) => a.key === k)));
  if (sort === "price-asc") rows.sort((a, b) => a.nightlyPrice - b.nightlyPrice);
  if (sort === "price-desc") rows.sort((a, b) => b.nightlyPrice - a.nightlyPrice);
  if (sort === "guests") rows.sort((a, b) => b.maxGuests - a.maxGuests);
  return rows.slice(0, limit).map((p) => ({ timezone: DEFAULT_TZ, property: property(p) }));
}

export function savedDetails(slug: string) {
  const p = data.properties.find((x) => x.slug === slug);
  return p && { property: property(p), reviews: data.reviews.filter((r) => r.propertySlug === slug).slice(0, 12) as Record<string, unknown>[], id: p.id, timezone: DEFAULT_TZ };
}
