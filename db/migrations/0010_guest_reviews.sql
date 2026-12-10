-- Guest reviews: a review request email after checkout, a private review link per booking,
-- and where each review came from.

-- HOST: typed in by the host in Admin > Reviews. GUEST: sent by the guest from the review link.
-- AIRBNB: copied from Airbnb by the host.
ALTER TABLE reviews ADD COLUMN source TEXT NOT NULL DEFAULT 'HOST' CHECK (source IN ('HOST', 'GUEST', 'AIRBNB'));

-- Hash of the secret in the emailed review link; set when the request is sent.
ALTER TABLE bookings
  ADD COLUMN review_token_hash   TEXT,
  ADD COLUMN review_requested_at TIMESTAMPTZ;
CREATE UNIQUE INDEX bookings_review_token_idx ON bookings(review_token_hash) WHERE review_token_hash IS NOT NULL;
