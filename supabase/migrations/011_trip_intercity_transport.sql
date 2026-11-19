-- Persist the user-confirmed intercity transport budget so itinerary generation can include it.
ALTER TABLE trips
  ADD COLUMN transport_mode text
    CHECK (transport_mode IN ('flight', 'train', 'other')),
  ADD COLUMN departure_place text,
  ADD COLUMN arrival_place text,
  ADD COLUMN intercity_transport_cents bigint
    CHECK (intercity_transport_cents IS NULL OR intercity_transport_cents >= 0);

