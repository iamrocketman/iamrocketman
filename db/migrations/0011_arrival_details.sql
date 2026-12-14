-- Private arrival details per apartment, sent only to confirmed guests 12 hours before check-in
-- (never shown on the public site): the exact unit, how to get in, Wi-Fi and a Google Maps link.
-- The values are typed in Admin > Properties; none are stored in the code.
ALTER TABLE properties
  ADD COLUMN unit_details        TEXT NOT NULL DEFAULT '',
  ADD COLUMN access_instructions TEXT NOT NULL DEFAULT '',
  ADD COLUMN wifi_name           TEXT NOT NULL DEFAULT '',
  ADD COLUMN wifi_password       TEXT NOT NULL DEFAULT '',
  ADD COLUMN maps_url            TEXT NOT NULL DEFAULT '';
