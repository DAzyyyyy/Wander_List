-- Public community posts are deliberately separate from private trip data.
-- Only the trip owner can schedule/revoke a post; only safe fields are exposed by RPC.
CREATE TABLE community_publications (
  trip_id uuid PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  anonymous boolean NOT NULL DEFAULT false,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  review text NOT NULL CHECK (length(trim(review)) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE community_publications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON community_publications FROM anon, authenticated;

CREATE OR REPLACE FUNCTION schedule_community_publication(p_trip_id uuid, p_anonymous boolean, p_rating integer, p_review text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM trips WHERE id = p_trip_id AND owner_id = auth.uid()) THEN
    RAISE EXCEPTION 'Only the trip owner can publish';
  END IF;
  IF p_anonymous IS NULL OR p_rating NOT BETWEEN 1 AND 5 OR p_rating IS NULL OR p_review IS NULL OR length(trim(p_review)) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'A rating and review are required';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM itineraries WHERE trip_id = p_trip_id AND is_active) THEN
    RAISE EXCEPTION 'An active itinerary is required';
  END IF;
  INSERT INTO community_publications (trip_id, owner_id, anonymous, rating, review)
  VALUES (p_trip_id, auth.uid(), p_anonymous, p_rating, trim(p_review))
  ON CONFLICT (trip_id) DO UPDATE SET anonymous = EXCLUDED.anonymous, rating = EXCLUDED.rating, review = EXCLUDED.review;
END $$;

CREATE OR REPLACE FUNCTION revoke_community_publication(p_trip_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  DELETE FROM community_publications WHERE trip_id = p_trip_id AND owner_id = auth.uid();
END $$;

CREATE OR REPLACE FUNCTION my_community_publication(p_trip_id uuid)
RETURNS TABLE(anonymous boolean, rating smallint, review text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT p.anonymous, p.rating, p.review FROM community_publications p WHERE p.trip_id = p_trip_id AND p.owner_id = auth.uid();
$$;

-- Wait until the end date has finished in every time zone (12:00 UTC on the following day).
-- No notes, precise times, lodging, coordinates, members, budgets, or invitation codes are returned.
CREATE OR REPLACE FUNCTION list_community_publications()
RETURNS TABLE(id uuid, city text, duration integer, author text, rating smallint, review text, days jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
 SELECT t.id, t.destination_city, (t.end_date - t.start_date + 1),
   CASE WHEN p.anonymous THEN NULL ELSE COALESCE(NULLIF(trim(pr.display_name), ''), 'WanderList user') END,
   p.rating, p.review,
   COALESCE((SELECT jsonb_agg(jsonb_build_object('day', d.day_index, 'stops', d.stops) ORDER BY d.day_index)
     FROM (SELECT ii.day_index, jsonb_agg(jsonb_build_object('title', ii.title, 'kind', ii.kind) ORDER BY ii.sort_order) AS stops
       FROM itinerary_items ii JOIN itineraries i ON i.id = ii.itinerary_id
       WHERE i.id = (SELECT id FROM itineraries WHERE trip_id = t.id AND is_active ORDER BY version DESC LIMIT 1)
         AND ii.kind IN ('poi', 'meal') GROUP BY ii.day_index) d), '[]'::jsonb)
 FROM community_publications p JOIN trips t ON t.id = p.trip_id JOIN profiles pr ON pr.id = p.owner_id
 WHERE now() >= ((t.end_date + 1)::timestamp + interval '12 hours') AT TIME ZONE 'UTC'
 ORDER BY p.created_at DESC;
$$;
REVOKE ALL ON FUNCTION schedule_community_publication(uuid, boolean, integer, text), revoke_community_publication(uuid), my_community_publication(uuid), list_community_publications() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION schedule_community_publication(uuid, boolean, integer, text), revoke_community_publication(uuid), my_community_publication(uuid), list_community_publications() TO authenticated;
