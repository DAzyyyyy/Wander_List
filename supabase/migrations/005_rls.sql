-- 原则：一切以 trip 成员身份为准。
-- SECURITY DEFINER 是必须的：否则函数内部再次触发 trip_members 的 RLS，形成无限递归。
CREATE OR REPLACE FUNCTION is_trip_member(t uuid) RETURNS boolean AS $$
  SELECT EXISTS (
    SELECT 1 FROM trip_members m
    WHERE m.trip_id = t AND m.user_id = auth.uid()
  );
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- profiles：只能读写自己；trip 同行人可读对方基本信息（分账要显示名字和头像）
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY profiles_self ON profiles FOR ALL USING (id = auth.uid()) WITH CHECK (id = auth.uid());
CREATE POLICY profiles_read_teammates ON profiles FOR SELECT USING (
  EXISTS (SELECT 1 FROM trip_members a JOIN trip_members b ON a.trip_id = b.trip_id
          WHERE a.user_id = auth.uid() AND b.user_id = profiles.id)
);

-- trips
ALTER TABLE trips ENABLE ROW LEVEL SECURITY;
CREATE POLICY trips_read   ON trips FOR SELECT USING (is_trip_member(id));
CREATE POLICY trips_insert ON trips FOR INSERT WITH CHECK (owner_id = auth.uid());
CREATE POLICY trips_update ON trips FOR UPDATE USING (owner_id = auth.uid());

-- trip_members：读同 trip；插入只允许把自己加进去（配合邀请码校验的 RPC）
ALTER TABLE trip_members ENABLE ROW LEVEL SECURITY;
CREATE POLICY tm_read   ON trip_members FOR SELECT USING (is_trip_member(trip_id));
CREATE POLICY tm_insert ON trip_members FOR INSERT WITH CHECK (user_id = auth.uid());

-- itineraries / itinerary_items：成员可读，写由 service role（Agent 服务）完成
ALTER TABLE itineraries ENABLE ROW LEVEL SECURITY;
CREATE POLICY itin_read ON itineraries FOR SELECT USING (is_trip_member(trip_id));

ALTER TABLE itinerary_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY item_read ON itinerary_items FOR SELECT USING (
  EXISTS (SELECT 1 FROM itineraries i WHERE i.id = itinerary_id AND is_trip_member(i.trip_id))
);

-- expenses：成员可读；只能录自己付的账；只能改自己录的且未进入结算的
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
CREATE POLICY exp_read   ON expenses FOR SELECT USING (is_trip_member(trip_id));
CREATE POLICY exp_insert ON expenses FOR INSERT WITH CHECK (is_trip_member(trip_id) AND payer_id = auth.uid());
CREATE POLICY exp_update ON expenses FOR UPDATE USING (payer_id = auth.uid() AND confirmed = false);
CREATE POLICY exp_delete ON expenses FOR DELETE USING (payer_id = auth.uid() AND confirmed = false);

-- expense_shares / settlements：只读，写入走 service role
ALTER TABLE expense_shares ENABLE ROW LEVEL SECURITY;
CREATE POLICY share_read ON expense_shares FOR SELECT USING (
  EXISTS (SELECT 1 FROM expenses e WHERE e.id = expense_id AND is_trip_member(e.trip_id))
);

ALTER TABLE settlements ENABLE ROW LEVEL SECURITY;
CREATE POLICY settle_read ON settlements FOR SELECT USING (is_trip_member(trip_id));

-- daily_bill_confirmations：成员可读，只能确认自己
ALTER TABLE daily_bill_confirmations ENABLE ROW LEVEL SECURITY;
CREATE POLICY dbc_read   ON daily_bill_confirmations FOR SELECT USING (is_trip_member(trip_id));
CREATE POLICY dbc_insert ON daily_bill_confirmations FOR INSERT WITH CHECK (user_id = auth.uid() AND is_trip_member(trip_id));

-- price_quotes：成员可读，写入走 service role
ALTER TABLE price_quotes ENABLE ROW LEVEL SECURITY;
CREATE POLICY quotes_read ON price_quotes FOR SELECT USING (trip_id IS NULL OR is_trip_member(trip_id));

-- 缓存表 / 评估表：客户端完全不可见，不建任何 policy = 只有 service role 能访问
ALTER TABLE poi_cache  ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_runs ENABLE ROW LEVEL SECURITY;

-- 加入 trip 的 RPC（邀请码不能直接暴露表）
CREATE OR REPLACE FUNCTION join_trip_by_code(code text) RETURNS uuid AS $$
DECLARE t uuid;
BEGIN
  SELECT id INTO t FROM trips WHERE invite_code = upper(code);
  IF t IS NULL THEN RAISE EXCEPTION 'INVALID_CODE'; END IF;
  INSERT INTO trip_members (trip_id, user_id) VALUES (t, auth.uid())
    ON CONFLICT (trip_id, user_id) DO NOTHING;
  RETURN t;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
