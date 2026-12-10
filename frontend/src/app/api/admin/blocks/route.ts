import { tx } from "@/server/db";
import { ApiError, Errors } from "@/server/errors";
import { body, isUuid, json, optStr, route, str } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { audit } from "@/server/security";
import { nightsBetween } from "@/server/dates";
import { lockPropertyCalendar } from "@/server/booking/availability";
import * as v from "@/server/validate";

export const POST = route(async (req) => {
  const u = await requireAdmin(req);
  const b = await body<Record<string, unknown>>(req);
  const propertyId = str(b, "propertyId");
  if (!isUuid(propertyId)) throw ApiError.badRequest("Invalid request body: propertyId: UUID parsing failed");
  const startIn = str(b, "startDate"), endIn = str(b, "endDate"), reasonIn = optStr(b, "reason");
  const e = new Errors();
  const a = v.date(e, "startDate", startIn);
  const z = v.date(e, "endDate", endIn);
  if (a && z) {
    if (z <= a) e.add("endDate", "End must be after start");
    else if (nightsBetween(a, z) > 730) e.add("endDate", "Range too long");
  }
  const reason = v.optText(e, "reason", reasonIn, 200);
  e.finish();
  const block = await tx(async (c) => {
    await lockPropertyCalendar(propertyId, c);
    const r = await c.query(
      `INSERT INTO blocked_dates (property_id, start_date, end_date, reason, created_by_id) VALUES ($1,$2,$3,$4,$5)
       RETURNING id, property_id AS "propertyId", start_date AS "startDate", end_date AS "endDate", reason`, [propertyId, a, z, reason, u.id]);
    return r.rows[0];
  });
  await audit(u.id, "block.created", "Property", propertyId, { start: a, end: z }, null);
  return json(block, { status: 201 });
});
