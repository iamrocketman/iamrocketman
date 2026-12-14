-- Guests can cancel or change their own confirmed booking from their account, under the
-- cancellation policy (src/lib/policy.ts), and the host tracks the refunds that follow.

-- Refund owed to the guest after a cancellation or a cheaper date change. The host sends it
-- (bKash/Nagad/Upay) and marks it sent; the money going out is also recorded as a negative payment.
ALTER TABLE bookings
  ADD COLUMN refund_due     BIGINT NOT NULL DEFAULT 0 CHECK (refund_due >= 0),
  ADD COLUMN refund_sent_at TIMESTAMPTZ,
  ADD COLUMN refund_note    TEXT;
CREATE INDEX bookings_refund_open_idx ON bookings(updated_at) WHERE refund_due > 0 AND refund_sent_at IS NULL;

ALTER TABLE payments DROP CONSTRAINT payments_kind_check;
ALTER TABLE payments ADD CONSTRAINT payments_kind_check CHECK (kind IN ('DEPOSIT', 'BALANCE', 'CHANGE', 'REFUND', 'OTHER'));

-- A guest's request to move a confirmed booking to other dates.
--   cheaper or same price: APPLIED at once.
--   dearer: AWAITING_PAYMENT (new dates held, PAY_WINDOW_HOURS to pay the difference)
--           -> PAYMENT_SUBMITTED -> APPLIED (host verified) or REJECTED; unpaid -> EXPIRED.
CREATE TABLE booking_changes (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id     UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  property_id    UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  old_check_in   DATE NOT NULL,
  old_check_out  DATE NOT NULL,
  new_check_in   DATE NOT NULL,
  new_check_out  DATE NOT NULL CHECK (new_check_out > new_check_in),
  new_nights     INT NOT NULL CHECK (new_nights > 0),
  new_nightly_rate BIGINT NOT NULL,
  new_subtotal   BIGINT NOT NULL,
  new_cleaning_fee BIGINT NOT NULL,
  new_total      BIGINT NOT NULL CHECK (new_total >= 0),
  difference     BIGINT NOT NULL,          -- new_total - old total (positive: guest pays more)
  status         TEXT NOT NULL CHECK (status IN ('AWAITING_PAYMENT', 'PAYMENT_SUBMITTED', 'APPLIED', 'EXPIRED', 'WITHDRAWN', 'REJECTED')),
  expires_at     TIMESTAMPTZ,
  method         TEXT,
  sender_number  TEXT,
  trx_id         TEXT UNIQUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at     TIMESTAMPTZ,
  decided_by     UUID REFERENCES users(id) ON DELETE SET NULL
);
-- At most one open change per booking.
CREATE UNIQUE INDEX booking_changes_open_idx ON booking_changes(booking_id) WHERE status IN ('AWAITING_PAYMENT', 'PAYMENT_SUBMITTED');
CREATE INDEX booking_changes_held_idx ON booking_changes(property_id, new_check_in) WHERE status IN ('AWAITING_PAYMENT', 'PAYMENT_SUBMITTED');
