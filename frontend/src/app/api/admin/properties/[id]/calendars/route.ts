import { queryOne } from "@/server/db";
import { ApiError } from "@/server/errors";
import { body, json, optStr, route, str, uuid } from "@/server/route";
import { requireAdmin, requireAdminRole } from "@/server/auth";
import { audit } from "@/server/security";
import { FeedFetchError, validateUrl } from "@/server/calendar/fetch";
import { syncCalendar } from "@/server/calendar/sync";
import { clean } from "@/server/validate";

export const POST = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  requireAdminRole(u);
  const id = uuid(p.id);
  const b = await body(req);
  const url = str(b, "url").trim(), nameIn = optStr(b, "name"), providerIn = optStr(b, "provider");
  if (Buffer.byteLength(url) > 2000) throw ApiError.badRequest("URL too long").withField("url");
  try {
    validateUrl(url);
  } catch (e) {
    if (e instanceof FeedFetchError) throw new ApiError(422, "VALIDATION_FAILED", e.message).withField("url");
    throw e;
  }
  const provider = providerIn && ["AIRBNB", "BOOKING_COM", "OTHER"].includes(providerIn) ? providerIn : "AIRBNB";
  const name = (nameIn === null ? "" : clean(nameIn)) || "Airbnb";
  const cal = (await queryOne<{ id: string }>("INSERT INTO external_calendars (property_id, provider, name, url) VALUES ($1,$2,$3,$4) RETURNING id",
    [id, provider, [...name].slice(0, 60).join(""), url]))!;
  await audit(u.id, "calendar.added", "Property", id, { calendar: cal.id }, null);
  return json(await syncCalendar(cal.id, "manual"), { status: 201 });
});
