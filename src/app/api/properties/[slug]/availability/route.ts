import { route } from "@/server/route";
import { propertyDetails } from "@/server/catalog";
import { availabilityFor } from "@/server/booking/public";

export const GET = route<{ slug: string }>(async (_req, { slug }) => {
  const d = await propertyDetails(slug);
  return availabilityFor(d.id, d.timezone);
});
