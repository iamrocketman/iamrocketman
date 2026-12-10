import { route } from "@/server/route";
import { activeProperty } from "@/server/properties";
import { availabilityFor } from "@/server/booking/public";

export const GET = route<{ slug: string }>(async (_req, { slug }) => {
  const row = await activeProperty(slug);
  return availabilityFor(row.id, row.timezone, 400);
});
