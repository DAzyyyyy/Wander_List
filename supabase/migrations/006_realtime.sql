-- ⚠️ ALTER PUBLICATION … ADD TABLE 不幂等，重复执行报错并中断 supabase db reset。
-- 只放在这一个文件里，不要挪到别处或重复调用。
ALTER TABLE expenses        REPLICA IDENTITY FULL;
ALTER TABLE settlements     REPLICA IDENTITY FULL;
ALTER TABLE itinerary_items REPLICA IDENTITY FULL;

ALTER PUBLICATION supabase_realtime ADD TABLE expenses;
ALTER PUBLICATION supabase_realtime ADD TABLE settlements;
ALTER PUBLICATION supabase_realtime ADD TABLE itinerary_items;
