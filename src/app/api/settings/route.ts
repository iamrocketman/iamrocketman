import { queryOne } from "@/server/db";
import { route } from "@/server/route";
import { cached, orSaved } from "@/server/cache";
import { savedSettings } from "@/server/snapshot";

const settings = cached("settings", () =>
  queryOne(
    `SELECT business_name AS "businessName", phone, whatsapp, email, address, facebook_url AS "facebookUrl", instagram_url AS "instagramUrl"
       FROM site_settings WHERE id = 1`,
  ),
);

export const GET = route(async () => orSaved<object | null>(settings(), savedSettings));
