import { route } from "@/server/route";
import { propertyDetails } from "@/server/catalog";
import { availabilityFor } from "@/server/booking/public";

/** The apartment, its photos, amenities and reviews, with the booked dates. */
export const GET = route<{ slug: string }>(async (_req, { slug }) => {
  const d = await propertyDetails(slug);
  const availability = await availabilityFor(d.id, d.timezone);
  return { ...d.property, reviews: d.reviews, availability };
});
