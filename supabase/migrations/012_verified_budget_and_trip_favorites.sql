-- Only user-confirmed/provider-backed intercity and lodging amounts belong in the budget.
ALTER TABLE trips
  ADD COLUMN intercity_transport_source text
    CHECK (intercity_transport_source IN ('manual', 'travelpayouts')),
  ADD COLUMN lodging_budget_cents bigint
    CHECK (lodging_budget_cents IS NULL OR lodging_budget_cents >= 0),
  ADD COLUMN lodging_budget_source text
    CHECK (lodging_budget_source IN ('manual'));

CREATE TABLE trip_favorites (
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, trip_id)
);

CREATE INDEX idx_trip_favorites_trip ON trip_favorites (trip_id);

ALTER TABLE trip_favorites ENABLE ROW LEVEL SECURITY;
CREATE POLICY trip_favorites_read ON trip_favorites FOR SELECT USING (
  user_id = auth.uid() AND is_trip_member(trip_id)
);
CREATE POLICY trip_favorites_insert ON trip_favorites FOR INSERT WITH CHECK (
  user_id = auth.uid() AND is_trip_member(trip_id)
);
CREATE POLICY trip_favorites_delete ON trip_favorites FOR DELETE USING (
  user_id = auth.uid()
);
