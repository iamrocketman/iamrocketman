import { query } from "@/server/db";
import { route } from "@/server/route";
import { REVIEW_SELECT } from "@/server/properties";

export const GET = route(async () => query(`${REVIEW_SELECT} WHERE r.is_published ORDER BY r.created_at DESC LIMIT 12`));
