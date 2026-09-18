-- 按 FK 依赖顺序建表。金额一律整数分（cents）+ 币种，绝不用 float。

-- ============================================================
-- profiles — auth.users 的一对一扩展，Pre-onboarding 答案落这里
-- ============================================================
CREATE TABLE profiles (
  id            uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name  text,
  avatar_url    text,
  pace          text NOT NULL DEFAULT 'balanced'
                CHECK (pace IN ('chill','balanced','packed')),
  daily_start   time NOT NULL DEFAULT '09:00',
  daily_end     time NOT NULL DEFAULT '21:00',
  interests     text[] NOT NULL DEFAULT '{}',
  diet          text[] NOT NULL DEFAULT '{}',
  lodging_pref  text NOT NULL DEFAULT 'hotel' CHECK (lodging_pref IN ('hotel','bnb','hostel','any')),
  default_currency text NOT NULL DEFAULT 'CNY',
  payment_note  text,
  daily_reminder_time time NOT NULL DEFAULT '21:00',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- trips
-- ============================================================
CREATE TABLE trips (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id      uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title         text NOT NULL,
  market        text NOT NULL CHECK (market IN ('domestic','overseas')),
  destination_city    text NOT NULL,
  destination_country text NOT NULL DEFAULT 'CN',
  dest_lat      double precision,
  dest_lng      double precision,
  start_date    date NOT NULL,
  end_date      date NOT NULL,
  party_size    int  NOT NULL DEFAULT 1 CHECK (party_size > 0),
  budget_cents  bigint,
  currency      text NOT NULL DEFAULT 'CNY',
  lodging_pref  text,
  base_hotel_name text,
  base_lat      double precision,
  base_lng      double precision,
  invite_code   text UNIQUE,
  status        text NOT NULL DEFAULT 'draft'
                CHECK (status IN ('draft','planned','ongoing','settled','archived')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);
CREATE TRIGGER trg_trips_updated_at BEFORE UPDATE ON trips
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- trip_members
-- ============================================================
CREATE TABLE trip_members (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id    uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role       text NOT NULL DEFAULT 'member' CHECK (role IN ('owner','member')),
  joined_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (trip_id, user_id)
);

-- ============================================================
-- itineraries / itinerary_items
-- ============================================================
CREATE TABLE itineraries (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id       uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  version       int  NOT NULL DEFAULT 1,
  is_active     boolean NOT NULL DEFAULT true,
  generated_by  text,
  agent_run_id  uuid,
  est_total_cents bigint,
  est_breakdown jsonb,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (trip_id, version)
);

CREATE TABLE itinerary_items (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  itinerary_id  uuid NOT NULL REFERENCES itineraries(id) ON DELETE CASCADE,
  day_index     int  NOT NULL,
  sort_order    int  NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('poi','meal','transit','lodging','free')),
  title         text NOT NULL,
  poi_id        text,
  lat           double precision,
  lng           double precision,
  start_time    time,
  end_time      time,
  duration_min  int,
  needs_reservation  boolean NOT NULL DEFAULT false,
  needs_ticket       boolean NOT NULL DEFAULT false,
  opening_hours      jsonb,
  ticket_price_cents bigint,
  est_cost_cents     bigint,
  rating        numeric(2,1),
  booking_url   text,
  notes         text,
  locked        boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_itinerary_items_updated_at BEFORE UPDATE ON itinerary_items
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- poi_cache — Provider 结果统一缓存
-- ============================================================
CREATE TABLE poi_cache (
  provider    text NOT NULL,
  poi_id      text NOT NULL,
  city        text NOT NULL,
  category    text,
  payload     jsonb NOT NULL,
  fetched_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  PRIMARY KEY (provider, poi_id)
);

-- ============================================================
-- price_quotes
-- ============================================================
CREATE TABLE price_quotes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id      uuid REFERENCES trips(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('flight','train','hotel','bnb')),
  provider     text NOT NULL,
  payload      jsonb NOT NULL,
  price_cents  bigint NOT NULL,
  currency     text NOT NULL,
  deep_link    text NOT NULL,
  fetched_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL
);

-- ============================================================
-- expenses / expense_shares
-- ============================================================
CREATE TABLE expenses (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id     uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  payer_id    uuid NOT NULL REFERENCES profiles(id),
  expense_date date NOT NULL,
  category    text NOT NULL DEFAULT 'other'
              CHECK (category IN ('food','transport','ticket','lodging','shopping','other')),
  title       text NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  currency    text NOT NULL DEFAULT 'CNY',
  source      text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','itinerary')),
  confirmed   boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_expenses_updated_at BEFORE UPDATE ON expenses
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE expense_shares (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_id  uuid NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES profiles(id),
  share_cents bigint NOT NULL CHECK (share_cents >= 0),
  UNIQUE (expense_id, user_id)
);

-- ============================================================
-- daily_bill_confirmations
-- ============================================================
CREATE TABLE daily_bill_confirmations (
  trip_id      uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES profiles(id),
  bill_date    date NOT NULL,
  confirmed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (trip_id, user_id, bill_date)
);

-- ============================================================
-- settlements
-- ============================================================
CREATE TABLE settlements (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id      uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  scope        text NOT NULL CHECK (scope IN ('daily','final')),
  bill_date    date,
  transfers    jsonb NOT NULL,
  net_balances jsonb NOT NULL,
  computed_at  timestamptz NOT NULL DEFAULT now()
);

-- ============================================================
-- agent_runs — 评估集和答辩指标全部从这张表出
-- ============================================================
CREATE TABLE agent_runs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id      uuid REFERENCES trips(id) ON DELETE SET NULL,
  kind         text NOT NULL CHECK (kind IN ('generate','replan')),
  model        text NOT NULL,
  prompt_version text NOT NULL,
  latency_ms   int,
  token_in     int,
  token_out    int,
  success      boolean NOT NULL,
  error_code   text,
  node_timings jsonb,
  created_at   timestamptz NOT NULL DEFAULT now()
);
