import { ApiError, Errors } from "@/server/errors";
import { body, route, str, uuid } from "@/server/route";
import { clientIp, enforce } from "@/server/security";
import { date } from "@/server/validate";
import { holdDates, parseHoldKey, releaseHold } from "@/server/booking/holds";

function key(b: unknown): string {
  const k = parseHoldKey(str(b, "key"));
  if (!k) throw ApiError.badRequest("Invalid request body: invalid field `key`");
  return k;
}

/** Keep the chosen dates for 5 minutes while the visitor fills in the form. */
export const POST = route(async (req) => {
  const b = await body(req, 4096);
  const k = key(b);
  const propertyId = uuid(str(b, "propertyId"), "propertyId");
  const e = new Errors();
  const checkIn = date(e, "checkIn", str(b, "checkIn"));
  const checkOut = date(e, "checkOut", str(b, "checkOut"));
  e.finish();
  // Stops one person from holding the whole calendar. A guest over the limit can still send a request.
  const ip = clientIp(req.headers);
  if (ip) await enforce(`hold:ip:${ip}`, 30, 600, "Too many date changes. Please wait a few minutes.");
  return holdDates(propertyId, checkIn!, checkOut!, k);
});

/** The visitor cleared the dates. */
export const DELETE = route(async (req) => {
  await releaseHold(key(await body(req, 4096)));
  return { ok: true };
});
