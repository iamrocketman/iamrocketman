-- Upay: a third wallet guests can pay to, next to bKash and Nagad.
ALTER TABLE payments DROP CONSTRAINT payments_method_check;
ALTER TABLE payments ADD CONSTRAINT payments_method_check
  CHECK (method IN ('CASH', 'BANK_TRANSFER', 'BKASH', 'NAGAD', 'UPAY', 'CARD', 'OTHER'));

ALTER TABLE site_settings ADD COLUMN upay_number TEXT NOT NULL DEFAULT '';
