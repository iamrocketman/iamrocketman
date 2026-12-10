import { query } from "@/server/db";
import { ApiError, Errors } from "@/server/errors";
import { body, later, optStr, route, str } from "@/server/route";
import { audit, clientIp, enforce } from "@/server/security";
import { optionalGuest } from "@/server/guest";
import { findReviewable, reviewInfo } from "@/server/reviews";
import { reviewSubmitted } from "@/server/notify/templates";
import * as v from "@/server/validate";

/** The stay being reviewed. The link secret comes in the X-Review-Token header. */
export const GET = route<{ reference: string }>(async (req, { reference }) => {
  const ip = clientIp(req.headers);
  if (ip) await enforce(`review:view:ip:${ip}`, 60, 600, "Too many requests. Please wait a few minutes.");
  const id = await findReviewable(reference, req.headers.get("x-review-token"), await optionalGuest(req));
  return reviewInfo(id);
});

/** Send a review. It is saved unpublished; the host publishes it from Admin > Reviews. */
export const POST = route<{ reference: string }>(async (req, { reference }) => {
  const b = await body(req);
  const t = optStr(b, "t");
  const rawComment = str(b, "comment");
  const rawOrigin = optStr(b, "guestOrigin");
  const rawName = optStr(b, "guestName");
  const rating = (b as Record<string, unknown>)?.rating;
  const ip = clientIp(req.headers);
  if (ip) await enforce(`review:submit:ip:${ip}`, 10, 3600, "Too many attempts. Please wait and try again.");
  const id = await findReviewable(reference, t, await optionalGuest(req));
  const info = (await reviewInfo(id)) as { reference: string; propertyName: string; guestFirstName: string; stayEnded: boolean; submitted: boolean };
  if (info.submitted) throw new ApiError(409, "ALREADY_REVIEWED", "You have already reviewed this stay. Thank you!");
  if (!info.stayEnded) throw new ApiError(409, "STAY_NOT_ENDED", "You can review your stay after checkout.");
  const e = new Errors();
  if (typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5) e.add("rating", "Choose 1 to 5 stars");
  const comment = v.text(e, "comment", rawComment, 5, 2000);
  const origin = v.optText(e, "guestOrigin", rawOrigin, 80);
  const name = rawName?.trim() ? v.text(e, "guestName", rawName, 2, 80) : info.guestFirstName || "Guest";
  e.finish();
  const rows = await query<{ id: string }>(
    `INSERT INTO reviews (property_id, booking_id, guest_name, guest_origin, rating, comment, is_published, source)
     SELECT property_id, id, $2, $3, $4, $5, false, 'GUEST' FROM bookings WHERE id = $1
     ON CONFLICT (booking_id) DO NOTHING RETURNING id`,
    [id, name, origin, rating, comment]);
  if (!rows.length) throw new ApiError(409, "ALREADY_REVIEWED", "You have already reviewed this stay. Thank you!");
  await audit(null, "review.submitted", "Review", rows[0].id, { reference: info.reference, rating }, ip);
  later(() => reviewSubmitted(id, info.reference, info.propertyName, name, rating as number));
  return reviewInfo(id);
});
