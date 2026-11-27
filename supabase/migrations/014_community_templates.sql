-- Community tab: curated reference itineraries (operator-maintained content, not user trips)
-- plus per-user favorites on them. Separate from trip_favorites (migration 012), which
-- favorites real trips — templates are editorial content, not something a user owns.
CREATE TABLE trip_templates (
  id            text PRIMARY KEY,
  city          text NOT NULL,
  city_en       text NOT NULL,
  summary       text NOT NULL,
  summary_en    text NOT NULL,
  duration_days int NOT NULL CHECK (duration_days > 0),
  author        text NOT NULL,
  tags          text[] NOT NULL DEFAULT '{}',
  tags_en       text[] NOT NULL DEFAULT '{}',
  -- [{titleZh, titleEn, stopsZh: [...], stopsEn: [...]}, ...], one entry per day.
  -- Same shape the iOS client already hardcodes in community/recommendations.ts, so
  -- seeding this table from that file is a straight copy.
  days          jsonb NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE trip_templates ENABLE ROW LEVEL SECURITY;
CREATE POLICY trip_templates_read ON trip_templates FOR SELECT TO authenticated USING (true);

CREATE TABLE template_favorites (
  user_id     uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  template_id text NOT NULL REFERENCES trip_templates(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, template_id)
);
CREATE INDEX idx_template_favorites_template ON template_favorites (template_id);

ALTER TABLE template_favorites ENABLE ROW LEVEL SECURITY;
CREATE POLICY template_favorites_read ON template_favorites FOR SELECT USING (
  user_id = auth.uid()
);
CREATE POLICY template_favorites_insert ON template_favorites FOR INSERT WITH CHECK (
  user_id = auth.uid()
);
CREATE POLICY template_favorites_delete ON template_favorites FOR DELETE USING (
  user_id = auth.uid()
);
