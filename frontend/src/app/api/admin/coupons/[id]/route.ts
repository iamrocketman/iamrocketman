import { pool, queryOne } from "@/server/db";
import { ApiError } from "@/server/errors";
import { body, route, uuid } from "@/server/route";
import { requireAdmin, requireAdminRole } from "@/server/auth";
import { audit } from "@/server/security";
import { checkCoupon, codeTaken, oneCoupon } from "@/server/admin/coupons";

export const PUT = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  requireAdminRole(u);
  const id = uuid(p.id);
  const c = checkCoupon(await body(req));
  const r = await pool().query(
    "UPDATE coupons SET code=$2, kind=$3, value=$4, max_uses=$5, expires_at=$6, active=$7, note=$8, updated_at=now() WHERE id=$1",
    [id, c.code, c.kind, c.value, c.maxUses, c.expiresAt, c.active, c.note]).catch((e) => { throw codeTaken(e); });
  if (!r.rowCount) throw ApiError.notFound("Coupon");
  await audit(u.id, "coupon.updated", "Coupon", id, { code: c.code, kind: c.kind, value: c.value, active: c.active }, null);
  return oneCoupon(id);
});

export const DELETE = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  requireAdminRole(u);
  const id = uuid(p.id);
  const row = await queryOne<{ code: string }>("DELETE FROM coupons WHERE id = $1 RETURNING code", [id]);
  if (!row) throw ApiError.notFound("Coupon");
  await audit(u.id, "coupon.deleted", "Coupon", id, { code: row.code }, null);
  return new Response(null, { status: 204 });
});
