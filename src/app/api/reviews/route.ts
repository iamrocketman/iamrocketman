import { query } from "@/server/db";
import { route } from "@/server/route";
import { REVIEW_SELECT } from "@/server/properties";
import { cached, orSaved } from "@/server/cache";
import { savedReviews } from "@/server/snapshot";

const latest = cached("reviews:12", () => query(`${REVIEW_SELECT} WHERE r.is_published ORDER BY r.created_at DESC LIMIT 12`));
const every = cached("reviews:all", () => query(`${REVIEW_SELECT} WHERE r.is_published ORDER BY r.created_at DESC LIMIT 500`));

/** Published reviews, newest first: the latest 12, or every one with ?all=1 (at most 500). */
export const GET = route(async (req) => {
  const all = new URL(req.url).searchParams.get("all") === "1";
  return orSaved<object[]>(all ? every() : latest(), () => savedReviews(all ? 500 : 12));
});
