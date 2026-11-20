# Wander List — PostgreSQL Schema (Supabase)

Region：**Singapore**（国内延迟可接受，海外也不绕路）。
所有表 `id uuid default gen_random_uuid()`，带 `created_at / updated_at timestamptz`，金额一律 **整数分（cents）+ 币种**，绝不用 float。

## 共享触发器
```sql
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$ LANGUAGE plpgsql;
```
每张带 `updated_at` 的表都挂 `BEFORE UPDATE` 触发器。

---

## `profiles`
`auth.users` 的一对一扩展。Pre-onboarding 的答案落在这里。

```sql
CREATE TABLE profiles (
  id            uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name  text,
  avatar_url    text,
  -- Pre-onboarding：旅游节奏
  pace          text NOT NULL DEFAULT 'balanced'
                CHECK (pace IN ('chill','balanced','packed')),
  daily_start   time NOT NULL DEFAULT '09:00',   -- 每天最早出门时间
  daily_end     time NOT NULL DEFAULT '21:00',
  interests     text[] NOT NULL DEFAULT '{}',    -- nature/history/food/shopping/art/nightlife
  diet          text[] NOT NULL DEFAULT '{}',    -- halal/vegetarian/no_spicy...
  lodging_pref  text NOT NULL DEFAULT 'hotel' CHECK (lodging_pref IN ('hotel','bnb','hostel','any')),
  default_currency text NOT NULL DEFAULT 'CNY',
  payment_note  text,                            -- 用户自填的收款方式备注（支付宝昵称 / 手机号等），仅用于生成转账 scheme 和展示
  daily_reminder_time time NOT NULL DEFAULT '21:00',  -- 每日记账提醒时间，本地通知按它触发
  onboarded_at  timestamptz,                     -- 问卷完成时间；NULL = 还没做完，iOS 根路由据此进 Onboarding（008 migration）
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
```
> `pace` 是 Agent 排期的硬输入：`chill`=2 景点/天，`balanced`=3，`packed`=4–5。

## `trips`
```sql
CREATE TABLE trips (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id      uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title         text NOT NULL,
  market        text NOT NULL CHECK (market IN ('domestic','overseas')), -- 决定走哪套 Provider
  destination_city    text NOT NULL,
  destination_country text NOT NULL DEFAULT 'CN',
  dest_lat      double precision,
  dest_lng      double precision,
  start_date    date NOT NULL,
  end_date      date NOT NULL,
  party_size    int  NOT NULL DEFAULT 1 CHECK (party_size > 0),
  budget_cents  bigint,                          -- 总预算，人均 = /party_size
  currency      text NOT NULL DEFAULT 'CNY',
  lodging_pref  text,                            -- 覆盖 profile 默认值
  base_hotel_name text,                          -- 用户选定/输入的住宿，route 的起点
  base_lat      double precision,
  base_lng      double precision,
  transport_mode text,                           -- flight / train / other
  departure_place text,
  arrival_place text,
  intercity_transport_cents bigint,              -- 用户确认或缓存参考的团队总额
  intercity_transport_source text,               -- manual / travelpayouts
  lodging_budget_cents bigint,                   -- 用户确认的全程住宿总额
  lodging_budget_source text,                    -- manual
  invite_code   text UNIQUE,                     -- 6 位大写字母数字
  status        text NOT NULL DEFAULT 'draft'
                CHECK (status IN ('draft','planned','ongoing','settled','archived')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);
```

## `trip_favorites`
收藏属于用户个人视图，同一行程的其他成员不会被同步收藏。

```sql
CREATE TABLE trip_favorites (
  user_id    uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  trip_id    uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, trip_id)
);
```

## `trip_members`
```sql
CREATE TABLE trip_members (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id    uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role       text NOT NULL DEFAULT 'member' CHECK (role IN ('owner','member')),
  joined_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (trip_id, user_id)
);
```

## `itineraries` / `itinerary_items`
一个 trip 可以有多版 itinerary（重新生成时新建一版，旧版保留，demo 时可做对比）。

```sql
CREATE TABLE itineraries (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id       uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  version       int  NOT NULL DEFAULT 1,
  is_active     boolean NOT NULL DEFAULT true,
  generated_by  text,                            -- hunyuan / qwen / deepseek
  agent_run_id  uuid,
  est_total_cents bigint,                        -- 预算估算总额
  est_breakdown jsonb,                           -- 估算 + 已确认来源；缺失交通/住宿保持 null
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (trip_id, version)
);

CREATE TABLE itinerary_items (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  itinerary_id  uuid NOT NULL REFERENCES itineraries(id) ON DELETE CASCADE,
  day_index     int  NOT NULL,                   -- 1-based
  sort_order    int  NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('poi','meal','transit','lodging','free')),
  title         text NOT NULL,
  poi_id        text,                            -- provider 侧 id，回查 poi_cache
  lat           double precision,
  lng           double precision,
  start_time    time,
  end_time      time,
  duration_min  int,
  -- 这三个标注位是产品上要显眼展示的
  needs_reservation  boolean NOT NULL DEFAULT false,
  needs_ticket       boolean NOT NULL DEFAULT false,
  opening_hours      jsonb,
  ticket_price_cents bigint,
  est_cost_cents     bigint,
  rating        numeric(2,1),
  booking_url   text,                            -- deep link
  notes         text,                            -- Agent 写给用户的一句话理由
  locked        boolean NOT NULL DEFAULT false,  -- replan 时不动它
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_items_itin_day ON itinerary_items (itinerary_id, day_index, sort_order);
```

## `poi_cache`
Provider 结果的统一缓存。**省 API 配额，也保证现场演示不依赖外网抖动。**
```sql
CREATE TABLE poi_cache (
  provider    text NOT NULL,        -- amap / google
  poi_id      text NOT NULL,
  city        text NOT NULL,
  category    text,                 -- attraction / restaurant / hotel
  payload     jsonb NOT NULL,       -- 归一化结构，见 providers.md
  fetched_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  PRIMARY KEY (provider, poi_id)
);
CREATE INDEX idx_poi_city_cat ON poi_cache (city, category, expires_at);
```
TTL：POI 7 天；机票/酒店报价 30 分钟（存 `price_quotes`）。

## `price_quotes`
```sql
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
```

## `expenses` / `expense_shares`
```sql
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
  confirmed   boolean NOT NULL DEFAULT false,      -- 用户在当日确认页点过 verify
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- 分摊明细：默认全员均摊，支持"这顿我没吃"
CREATE TABLE expense_shares (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_id  uuid NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES profiles(id),
  share_cents bigint NOT NULL CHECK (share_cents >= 0),
  UNIQUE (expense_id, user_id)
);
```
> `source` 只有两个取值：`manual`（用户在「今日快速记账」页手动录的，绝大多数走这条）和 `itinerary`（从行程预估账单一键带过来的）。**不存在任何支付 / 账单 API 导入渠道**，理由见 [README.md](../README.md) 的 D3。

> **余数规则（写进单元测试）：** `amount_cents` 除不尽人数时，余数按 `user_id` 字典序分给前 k 人，每人 +1 分。保证 `sum(share_cents) == amount_cents` 恒成立。

## `daily_bill_confirmations`
```sql
CREATE TABLE daily_bill_confirmations (
  trip_id      uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES profiles(id),
  bill_date    date NOT NULL,
  confirmed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (trip_id, user_id, bill_date)
);
```
某一天全员都有记录 → 触发结算计算（DB trigger 或 Edge Function）。

## `settlements`
```sql
CREATE TABLE settlements (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id      uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  scope        text NOT NULL CHECK (scope IN ('daily','final')),
  bill_date    date,                 -- scope='daily' 时非空
  transfers    jsonb NOT NULL,       -- [{from_user_id,to_user_id,amount_cents}]
  net_balances jsonb NOT NULL,       -- {user_id: net_cents}
  computed_at  timestamptz NOT NULL DEFAULT now()
);
```

## `agent_runs`
评估集和答辩要的指标全部从这张表出。
```sql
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
  node_timings jsonb,                -- LangGraph 每个节点耗时
  created_at   timestamptz NOT NULL DEFAULT now()
);
```

## 关系图
```
auth.users ─1:1─ profiles
profiles ─1:N─ trips (owner)
trips ─1:N─ trip_members ─N:1─ profiles
trips ─1:N─ itineraries ─1:N─ itinerary_items
trips ─1:N─ expenses ─1:N─ expense_shares
trips ─1:N─ daily_bill_confirmations
trips ─1:N─ settlements
trips ─1:N─ price_quotes
```

## Realtime
```sql
ALTER TABLE expenses        REPLICA IDENTITY FULL;
ALTER TABLE settlements     REPLICA IDENTITY FULL;
ALTER TABLE itinerary_items REPLICA IDENTITY FULL;
ALTER PUBLICATION supabase_realtime ADD TABLE expenses;
ALTER PUBLICATION supabase_realtime ADD TABLE settlements;
ALTER PUBLICATION supabase_realtime ADD TABLE itinerary_items;
```
> ⚠️ `ALTER PUBLICATION … ADD TABLE` **不幂等**，重复执行报错并中断 `supabase db reset`。只放在 `006_realtime.sql` 一个文件里。
