import { route } from "@/server/route";
import { rateLimit } from "@/server/security";
import { syncAll } from "@/server/calendar/sync";
import { tick } from "@/server/reminders";
import { allow } from "@/server/throttle";

// Called every 15 minutes by a GitHub Actions schedule (.github/workflows/tick.yml), so the
// guest emails go out on time (12 hours before check-in and check-out, 2 hours after check-out)
// even when nobody is using the site. Vercel Hobby cron runs only once a day.
//
// No secret is needed: this does exactly what any visitor's API call already triggers
// (see scheduleTick), and the shared rate limits make extra calls do nothing.
export const maxDuration = 60;

export const GET = route(async () => {
  // Repeated calls (or a flood) stop here, before the database is touched.
  if (!allow("cron:tick", 1, 30_000)) return { ran: false, synced: false };
  const synced = await rateLimit("system:sync", 1, 1800).catch(() => false);
  if (synced) await syncAll("scheduled");
  const ran = await rateLimit("system:tick", 1, 60).catch(() => false);
  if (ran) await tick();
  return { ran, synced };
});
