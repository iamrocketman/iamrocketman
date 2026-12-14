import "server-only";

export const BOOKING_COLS =
  "id, reference, property_id, check_in, check_out, nights, guests, guest_name, guest_email, guest_phone, guest_message, nightly_rate, subtotal, cleaning_fee, total_amount, currency, status, payment_status, source, internal_notes, confirmed_at, cancelled_at, cancel_reason, deposit_amount, balance_amount, approval_expires_at, payment_expires_at, approved_at, rejected_at, created_at, updated_at, coupon_code, discount_amount, refund_due, refund_sent_at, refund_note";

/** A bookings row as selected with BOOKING_COLS. */
export type BookingRow = {
  id: string; reference: string; property_id: string; check_in: string; check_out: string; nights: number; guests: number;
  guest_name: string; guest_email: string; guest_phone: string; guest_message: string | null;
  nightly_rate: number; subtotal: number; cleaning_fee: number; total_amount: number; currency: string;
  status: string; payment_status: string; source: string; internal_notes: string | null;
  confirmed_at: Date | null; cancelled_at: Date | null; cancel_reason: string | null;
  deposit_amount: number; balance_amount: number; approval_expires_at: Date | null; payment_expires_at: Date | null;
  approved_at: Date | null; rejected_at: Date | null; created_at: Date; updated_at: Date;
  coupon_code: string | null; discount_amount: number;
  refund_due: number; refund_sent_at: Date | null; refund_note: string | null;
};

/** The API's `Booking` shape (camelCase). */
export function bookingDto(b: BookingRow) {
  return {
    id: b.id, reference: b.reference, propertyId: b.property_id, checkIn: b.check_in, checkOut: b.check_out, nights: b.nights,
    guests: b.guests, guestName: b.guest_name, guestEmail: b.guest_email, guestPhone: b.guest_phone, guestMessage: b.guest_message,
    nightlyRate: b.nightly_rate, subtotal: b.subtotal, cleaningFee: b.cleaning_fee, totalAmount: b.total_amount, currency: b.currency,
    status: b.status, paymentStatus: b.payment_status, source: b.source, internalNotes: b.internal_notes,
    confirmedAt: b.confirmed_at, cancelledAt: b.cancelled_at, cancelReason: b.cancel_reason,
    depositAmount: b.deposit_amount, balanceAmount: b.balance_amount, approvalExpiresAt: b.approval_expires_at,
    paymentExpiresAt: b.payment_expires_at, approvedAt: b.approved_at, rejectedAt: b.rejected_at,
    createdAt: b.created_at, updatedAt: b.updated_at, couponCode: b.coupon_code, discountAmount: b.discount_amount,
    refundDue: b.refund_due, refundSentAt: b.refund_sent_at, refundNote: b.refund_note,
  };
}
