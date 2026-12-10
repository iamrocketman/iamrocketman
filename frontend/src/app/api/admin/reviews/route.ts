import { query } from "@/server/db";
import { ApiError, Errors } from "@/server/errors";
import { body, isUuid, optStr, route, str } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { audit } from "@/server/security";
import * as v from "@/server/validate";

export const GET = route(async (req) => {
  await requireAdmin(req);
  return query(
    `SELECT r.id, r.property_id AS "propertyId", p.name AS "propertyName", r.guest_name AS "guestName", r.guest_origin AS "guestOrigin", r.rating,
            r.comment, r.is_published AS "isPublished", r.created_at AS "createdAt"
       FROM reviews r LEFT JOIN properties p ON p.id = r.property_id ORDER BY r.created_at DESC`);
});

export const POST = route(async (req) => {
  const u = await requireAdmin(req);
  const b = await body<Record<string, unknown>>(req);
  const pid = b?.propertyId ?? null;
  if (pid !== null && !isUuid(pid)) throw ApiError.badRequest("Invalid request body: propertyId: UUID parsing failed");
  const guestName = str(b, "guestName"), comment = str(b, "comment"), origin = optStr(b, "guestOrigin");
  if (typeof b.rating !== "number" || !Number.isInteger(b.rating)) throw ApiError.badRequest("Invalid request body: missing or invalid field `rating`");
  if (typeof b.isPublished !== "boolean") throw ApiError.badRequest("Invalid request body: missing or invalid field `isPublished`");
  const e = new Errors();
  const name = v.text(e, "guestName", guestName, 2, 80);
  const o = v.optText(e, "guestOrigin", origin, 80);
  const c = v.text(e, "comment", comment, 5, 2000);
  v.intRange(e, "rating", b.rating, 1, 5);
  e.finish();
  await query("INSERT INTO reviews (property_id, guest_name, guest_origin, rating, comment, is_published) VALUES ($1,$2,$3,$4,$5,$6)",
    [pid, name, o, b.rating, c, b.isPublished]);
  await audit(u.id, "review.created", "Review", null, null, null);
  return new Response(null, { status: 201 });
});
