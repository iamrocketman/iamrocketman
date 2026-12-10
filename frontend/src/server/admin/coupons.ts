import "server-only";
import { queryOne } from "../db";
import { ApiError, Errors } from "../errors";
import { normalise, validCode } from "../booking/coupon";
import { text } from "../validate";

export const COUPON_SELECT = `SELECT c.id, c.code, c.kind, c.value, c.max_uses AS "maxUses", c.expires_at AS "expiresAt", c.active, c.note, c.created_at AS "createdAt",
    (SELECT count(*) FROM bookings b WHERE b.coupon_id = c.id AND b.status NOT IN ('REJECTED', 'CANCELLED')) AS uses
  FROM coupons c `;

export type CouponInput = { code: string; kind: string; value: number; maxUses: number | null; expiresAt: Date | null; active: boolean; note: string };

/** Parse and validate the coupon body (same shape and messages as the Rust API). */
export function checkCoupon(b: Record<string, unknown> | null): CouponInput {
  const bad = (k: string) => ApiError.badRequest(`Invalid request body: missing or invalid field \`${k}\``);
  if (!b || typeof b.code !== "string") throw bad("code");
  if (typeof b.kind !== "string") throw bad("kind");
  if (typeof b.value !== "number" || !Number.isInteger(b.value)) throw bad("value");
  const maxUses = b.maxUses ?? null;
  if (maxUses !== null && (typeof maxUses !== "number" || !Number.isInteger(maxUses))) throw bad("maxUses");
  let expiresAt: Date | null = null;
  if (b.expiresAt !== undefined && b.expiresAt !== null) {
    if (typeof b.expiresAt !== "string" || Number.isNaN(new Date(b.expiresAt).getTime())) throw bad("expiresAt");
    expiresAt = new Date(b.expiresAt);
  }
  const active = b.active === undefined ? true : b.active;
  if (typeof active !== "boolean") throw bad("active");
  const noteIn = b.note === undefined ? "" : b.note;
  if (typeof noteIn !== "string") throw bad("note");

  const e = new Errors();
  const code = normalise(b.code);
  if (!validCode(code)) e.add("code", "3-30 letters, numbers, - or _");
  const kind = b.kind.trim().toUpperCase();
  if (kind === "PERCENT") {
    if (b.value < 1 || b.value > 100) e.add("value", "Between 1 and 100");
  } else if (kind === "AMOUNT") {
    if (b.value < 1 || b.value > 10_000_000) e.add("value", "Enter an amount in taka");
  } else e.add("kind", "Choose percent or amount");
  if (maxUses !== null && (maxUses as number) < 1) e.add("maxUses", "At least 1, or leave empty for no limit");
  const note = text(e, "note", noteIn, 0, 200);
  e.finish();
  return { code, kind, value: b.value, maxUses: maxUses as number | null, expiresAt, active, note };
}

export function codeTaken(e: unknown): unknown {
  if ((e as { code?: string })?.code === "23505") return new ApiError(409, "CODE_TAKEN", "That code already exists").withField("code");
  return e;
}

export async function oneCoupon(id: string) {
  const c = await queryOne(COUPON_SELECT + "WHERE c.id = $1", [id]);
  if (!c) throw ApiError.notFound("Coupon");
  return c;
}
