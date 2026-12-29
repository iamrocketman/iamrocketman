-- A visitor who picks dates keeps them for 5 minutes while filling in the booking form.
-- Nothing has to run when the time is up: a hold past expires_at simply no longer counts.
CREATE TABLE date_holds (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  check_in    DATE NOT NULL,
  check_out   DATE NOT NULL,
  key_hash    TEXT NOT NULL UNIQUE,   -- hash of the browser tab's secret key: one hold per tab
  expires_at  TIMESTAMPTZ NOT NULL,
  CONSTRAINT date_holds_dates_valid CHECK (check_out > check_in)
);
CREATE INDEX date_holds_property_idx ON date_holds(property_id, expires_at);
