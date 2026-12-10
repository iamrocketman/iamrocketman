import { tx } from "@/server/db";
import { ApiError, Errors } from "@/server/errors";
import { body, json, optStr, route, str, uuid } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { audit } from "@/server/security";
import { recomputePaymentStatus } from "@/server/booking/flow";
import { loadBooking, PAY_METHODS, PAYMENT_COLS } from "@/server/admin/bookings";
import { optText } from "@/server/validate";

export const POST = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  const id = uuid(p.id);
  const b = await body<Record<string, unknown>>(req);
  if (typeof b?.amount !== "number" || !Number.isInteger(b.amount)) throw ApiError.badRequest("Invalid request body: missing or invalid field `amount`");
  const amount = b.amount;
  const method = str(b, "method");
  const notesIn = optStr(b, "notes");
  const paidAtIn = optStr(b, "paidAt");
  const paidAt = paidAtIn === null ? null : new Date(paidAtIn);
  if (paidAt && Number.isNaN(paidAt.getTime())) throw ApiError.badRequest("Invalid request body: paidAt: invalid date-time");
  await loadBooking(id);
  const e = new Errors();
  if (amount === 0 || Math.abs(amount) > 100_000_000) e.add("amount", "Enter a non-zero amount");
  if (!PAY_METHODS.includes(method)) e.add("method", "Invalid method");
  const notes = optText(e, "notes", notesIn, 1000);
  e.finish();
  const pay = await tx(async (c) => {
    const r = await c.query(
      `INSERT INTO payments (booking_id, amount, method, status, paid_at, notes, kind, review, verified_at, verified_by)
       VALUES ($1, $2, $3, $4, COALESCE($5, now()), $6, 'OTHER', 'VERIFIED', now(), $7) RETURNING ${PAYMENT_COLS}`,
      [id, amount, method, amount < 0 ? "REFUNDED" : "PAID", paidAt, notes, u.id]);
    await recomputePaymentStatus(c, id);
    return r.rows[0];
  });
  await audit(u.id, "payment.recorded", "Booking", id, { amount, method }, null);
  return json(pay, { status: 201 });
});
