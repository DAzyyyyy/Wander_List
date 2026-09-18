-- design/database/schema.md 里明确点名的两个索引
CREATE INDEX idx_items_itin_day ON itinerary_items (itinerary_id, day_index, sort_order);
CREATE INDEX idx_poi_city_cat   ON poi_cache (city, category, expires_at);

-- 补充：Postgres 不会给外键自动建索引，这些是高频 JOIN/过滤路径
CREATE INDEX idx_trips_owner              ON trips (owner_id);
CREATE INDEX idx_trip_members_user        ON trip_members (user_id);
CREATE INDEX idx_itineraries_trip         ON itineraries (trip_id) WHERE is_active;
CREATE INDEX idx_price_quotes_trip        ON price_quotes (trip_id);
CREATE INDEX idx_expenses_trip_date       ON expenses (trip_id, expense_date);
CREATE INDEX idx_expense_shares_user      ON expense_shares (user_id);
CREATE INDEX idx_settlements_trip         ON settlements (trip_id, scope, bill_date);
CREATE INDEX idx_agent_runs_trip          ON agent_runs (trip_id, created_at);
