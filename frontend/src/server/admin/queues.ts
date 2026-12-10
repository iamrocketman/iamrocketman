import "server-only";
import { query, queryOne } from "../db";
import { audit } from "../security";
import { payLink } from "../notify/templates";
import { findConflicts } from "../booking/availability";
import { bookingDto, type BookingRow } from "../booking/model";
import type { AdminUser } from "../auth";

// Host work queues (backend/src/http/admin_flow.rs).

export const QUEUE_SELECT = `SELECT b.id, b.reference, b.property_id AS "propertyId", p.name AS "propertyName", b.status, b.guest_name AS "guestName",
    b.guest_phone AS "guestPhone", b.guest_email AS "guestEmail", b.check_in AS "checkIn", b.check_out AS "checkOut", b.nights, b.guests,
    b.total_amount AS "totalAmount", b.deposit_amount AS "depositAmount", b.balance_amount AS "balanceAmount", b.coupon_code AS "couponCode",
    b.discount_amount AS "discountAmount", b.created_at AS "createdAt", b.approval_expires_at AS "approvalExpiresAt",
    b.payment_expires_at AS "paymentExpiresAt",
    (SELECT COALESCE(sum(pm.amount), 0)::bigint FROM payments pm WHERE pm.booking_id = b.id AND pm.review = 'VERIFIED') AS "amountPaid"
  FROM bookings b JOIN properties p ON p.id = b.property_id `;

export type QueueItem = Record<string, unknown> & {
  id: string; propertyId: string; checkIn: string; checkOut: string; totalAmount: number; amountPaid: number;
  availability?: string; clashes?: string[]; payment?: unknown; calendarCheckedAt?: Date | null; calendarProblem?: boolean;
};

/** Defaults for the fields the Rust struct always serialised. */
export const queueDefaults = (it: QueueItem): QueueItem => ({ availability: "", clashes: [], payment: null, calendarCheckedAt: null, calendarProblem: false, ...it });

export async function withAvailability(items: QueueItem[]): Promise<QueueItem[]> {
  for (const it of items) {
    const c = await findConflicts(it.propertyId, it.checkIn, it.checkOut, it.id);
    it.availability = c.length ? "clash" : "free";
    it.clashes = c.map((x) => x.label);
    const r = (await queryOne<{ checked: Date | null; problem: boolean | null }>(
      `SELECT min(last_success_at) AS checked, bool_or(last_success_at IS NULL OR last_error IS NOT NULL) AS problem
         FROM external_calendars WHERE property_id = $1 AND is_active`, [it.propertyId]))!;
    it.calendarCheckedAt = r.checked;
    it.calendarProblem = r.problem ?? false;
  }
  return items.map(queueDefaults);
}

export function actionReason(b: { reason?: unknown }): string | null {
  if (typeof b.reason !== "string") return null;
   
  const r = [...b.reason.replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g, "").trim()].slice(0, 500).join("");
  return r || null;
}

export async function logAction(u: AdminUser, action: string, b: BookingRow, details: Record<string, unknown>) {
  await audit(u.id, action, "Booking", b.id, { ...details, reference: b.reference, status: b.status }, null);
}

export const withLink = (b: BookingRow, token: string) => ({ ...bookingDto(b), payLink: payLink(b, token) });

export async function queueQuery(where: string, params: unknown[] = []) {
  return query<QueueItem>(QUEUE_SELECT + where, params);
}
