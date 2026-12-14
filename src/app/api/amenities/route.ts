import { query } from "@/server/db";
import { route } from "@/server/route";
import { cached } from "@/server/cache";

const amenities = cached("amenities", () =>
  query(
    `SELECT a.id, a.key, a.name, a.icon, a.category FROM amenities a
      WHERE EXISTS (SELECT 1 FROM property_amenities pa JOIN properties p ON p.id = pa.property_id WHERE pa.amenity_id = a.id AND p.status = 'ACTIVE')
      ORDER BY a.sort_order, a.name`,
  ),
);

export const GET = route(async () => amenities());
