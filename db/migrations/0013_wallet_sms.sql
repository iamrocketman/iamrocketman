-- Automatic payment checking: an Android phone passes on the "money received" SMS from bKash,
-- Nagad and Upay, and a guest's payment that matches one is verified without the host.

-- One row per SMS that was read as money received. The SMS text itself is never stored.
CREATE TABLE wallet_receipts (
  trx_id     TEXT PRIMARY KEY,
  method     TEXT NOT NULL CHECK (method IN ('BKASH', 'NAGAD', 'UPAY')),
  amount     BIGINT NOT NULL,          -- whole taka, rounded down
  payer      TEXT NOT NULL,            -- as the wallet shows it; some digits may be hidden
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The phone's secret key (NULL = automatic checking is off), and when it last sent an SMS.
ALTER TABLE site_settings
  ADD COLUMN sms_key          TEXT,
  ADD COLUMN sms_seen_at      TIMESTAMPTZ,
  ADD COLUMN sms_seen_payment BOOLEAN NOT NULL DEFAULT false;
