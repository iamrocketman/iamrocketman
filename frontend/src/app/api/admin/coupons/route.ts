import { query, queryOne } from "@/server/db";
import { body, route } from "@/server/route";
import { requireAdmin, requireAdminRole } from "@/server/auth";
import { audit } from "@/server/security";
import { checkCoupon, codeTaken, COUPON_SELECT, oneCoupon } from "@/server/admin/coupons";

export const GET = route(async (req) => {
  await requireAdmin(req);
  return query(COUPON_SELECT + "ORDER BY c.active DESC, c.created_at DESC");
});

export const POST = route(async (req) => {
  const u = await requireAdmin(req);
  requireAdminRole(u);
  const c = checkCoupon(await body(req));
  const row = await queryOne<{ id: string }>(
    "INSERT INTO coupons (code, kind, value, max_uses, expires_at, active, note) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id",
    [c.code, c.kind, c.value, c.maxUses, c.expiresAt, c.active, c.note]).catch((e) => { throw codeTaken(e); });
  await audit(u.id, "coupon.created", "Coupon", row!.id, { code: c.code, kind: c.kind, value: c.value }, null);
  return oneCoupon(row!.id);
});
