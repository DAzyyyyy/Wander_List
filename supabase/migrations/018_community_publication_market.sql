-- Expose each published trip's market (domestic/overseas) so the client can pick
-- Amap vs Google for that trip's place photos (GET /api/community/place-search
-- already accepts a market param as of PR #128; this is the missing supply side).
--
-- RETURNS TABLE shape changes, which Postgres does not allow via a plain
-- CREATE OR REPLACE — the function has to be dropped and recreated, which also
-- drops its grants. Re-applying the same REVOKE/GRANT pair 017 set is not
-- optional: without it this function would default back to PUBLIC-executable.
DROP FUNCTION list_community_publications();

CREATE FUNCTION list_community_publications()
RETURNS TABLE(id uuid, city text, market text, duration integer, author text, rating smallint, review text, days jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
 SELECT t.id, t.destination_city, t.market, (t.end_date - t.start_date + 1),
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
REVOKE ALL ON FUNCTION list_community_publications() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION list_community_publications() TO authenticated;
