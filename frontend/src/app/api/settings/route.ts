import { queryOne } from "@/server/db";
import { route } from "@/server/route";

export const GET = route(async () =>
  queryOne(
    `SELECT business_name AS "businessName", phone, whatsapp, email, address, facebook_url AS "facebookUrl", instagram_url AS "instagramUrl"
       FROM site_settings WHERE id = 1`,
  ),
);
