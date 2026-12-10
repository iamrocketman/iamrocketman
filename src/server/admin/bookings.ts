import "server-only";
import { queryOne } from "../db";
import { ApiError } from "../errors";
import { BOOKING_COLS, type BookingRow } from "../booking/model";

export const PAY_METHODS = ["CASH", "BANK_TRANSFER", "BKASH", "NAGAD", "UPAY", "CARD", "OTHER"];

export const PAYMENT_COLS = `id, amount, currency, method, status, provider, provider_ref AS "providerRef", paid_at AS "paidAt", notes,
  created_at AS "createdAt", kind, trx_id AS "trxId", sender_number AS "senderNumber", review, verified_at AS "verifiedAt"`;

export async function loadBooking(id: string): Promise<BookingRow> {
  const b = await queryOne<BookingRow>(`SELECT ${BOOKING_COLS} FROM bookings WHERE id = $1`, [id]);
  if (!b) throw ApiError.notFound("Booking");
  return b;
}

/** The optional `notify` / `reason` body the action routes take. */
export function flags(b: unknown): { notify: boolean; reason: unknown } {
  const o = (b ?? {}) as Record<string, unknown>;
  if (o.notify !== undefined && o.notify !== null && typeof o.notify !== "boolean") throw ApiError.badRequest("Invalid request body: invalid field `notify`");
  return { notify: (o.notify as boolean | null | undefined) ?? true, reason: o.reason };
}
