-- Second batch of UX feedback: flight-time day-1/day-N constraints, meal toggles/pacing,
-- weekday vs weekend play windows, and saved free-text preference tags. Nightlife/sunrise
-- interests need no column: profiles.interests is an unconstrained text[], new values are
-- purely an application-level enum extension (see 003_tables.sql).
ALTER TABLE trips
  ADD COLUMN inbound_arrival_time time,
  ADD COLUMN outbound_departure_time time;

ALTER TABLE profiles
  ADD COLUMN meals_enabled text[] NOT NULL DEFAULT '{breakfast,lunch,dinner}'
    CHECK (meals_enabled <@ ARRAY['breakfast','lunch','dinner']),
  ADD COLUMN meal_pace text NOT NULL DEFAULT 'flexible'
    CHECK (meal_pace IN ('early','normal','late','flexible')),
  -- Both pairs nullable: unset means "don't schedule heavily" for that day type.
  -- Kept alongside the existing daily_start/daily_end rather than replacing them,
  -- so older clients/Agent code that only reads those two keeps working.
  ADD COLUMN weekday_start time,
  ADD COLUMN weekday_end time,
  ADD COLUMN weekend_start time,
  ADD COLUMN weekend_end time,
  ADD COLUMN saved_preference_tags text[] NOT NULL DEFAULT '{}';
