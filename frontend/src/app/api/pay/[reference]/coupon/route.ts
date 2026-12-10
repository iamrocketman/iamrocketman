import { body, optStr, route } from "@/server/route";
import { audit, clientIp, enforce } from "@/server/security";
import { optionalGuest } from "@/server/guest";
import { findPayable, payInfo } from "@/server/pay";
import { applyCoupon, removeCoupon } from "@/server/booking/coupon";

/** Apply a coupon before paying, or remove it by sending no code. Amounts are worked out here. */
export const POST = route<{ reference: string }>(async (req, { reference }) => {
  const b = await body(req);
  const t = optStr(b, "t");
  const rawCode = optStr(b, "code");
  const ip = clientIp(req.headers);
  if (ip) await enforce(`pay:coupon:ip:${ip}`, 20, 3600, "Too many attempts. Please wait and try again.");
  const id = await findPayable(reference, t, await optionalGuest(req));
  // Stops guessing codes through one booking.
  await enforce(`pay:coupon:booking:${id}`, 10, 3600, "Too many attempts for this booking. Please contact us.");
  const code = rawCode?.trim() || null;
  const bk = code ? await applyCoupon(id, code) : await removeCoupon(id);
  await audit(null, code ? "coupon.applied" : "coupon.removed", "Booking", id,
    { reference: bk.reference, code: bk.coupon_code, discount: bk.discount_amount, total: bk.total_amount }, ip);
  return payInfo(id);
});
