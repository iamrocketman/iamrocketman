import { ApiError } from "@/server/errors";
import { route } from "@/server/route";
import { buildPropertyExport } from "@/server/calendar/sync";

/** iCal export for one property (import this URL into Airbnb). The token is secret. */
export const GET = route<{ token: string }>(async (_req, { token: raw }) => {
  const token = raw.endsWith(".ics") ? raw.slice(0, -4) : raw;
  if (token.length > 100) throw ApiError.notFound("Calendar");
  const ics = await buildPropertyExport(token);
  if (ics === null) throw ApiError.notFound("Calendar");
  return new Response(ics, {
    headers: { "content-type": "text/calendar; charset=utf-8", "cache-control": "no-store", "content-disposition": 'inline; filename="lakeviewstay.ics"' },
  });
});
