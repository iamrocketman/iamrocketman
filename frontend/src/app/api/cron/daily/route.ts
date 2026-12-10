import { timingSafeEqual } from "node:crypto";
import { ApiError } from "@/server/errors";
import { route } from "@/server/route";
import { config } from "@/server/env";
import { daily } from "@/server/reminders";

// Vercel Cron (vercel.json) calls this once a day with `Authorization: Bearer $CRON_SECRET`:
// sync every Airbnb calendar, send reminders, expire holds, complete past stays and clean up.
// Between runs the same work happens after API traffic (see scheduleTick), so this is the backstop.
export const maxDuration = 60;

function authorised(req: Request): boolean {
  const secret = config.cronSecret;
  if (!secret) return false; // not configured: refuse rather than run for anyone
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

export const GET = route(async (req) => {
  if (!authorised(req)) throw ApiError.unauthorized();
  return daily();
});
