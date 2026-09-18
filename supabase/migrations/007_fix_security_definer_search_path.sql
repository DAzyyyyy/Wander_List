-- 修复：Supabase Auth 服务以 supabase_auth_admin 角色插入 auth.users，
-- 该角色默认 search_path 不含 public，导致 handle_new_user() 里的
-- "INSERT INTO profiles" 找不到表，报 "Database error creating new user"。
-- SECURITY DEFINER 函数必须显式 SET search_path，并用 schema 限定名，
-- 这是 Supabase 官方文档点名的坑，顺带把另外两个 SECURITY DEFINER 函数也补上。

CREATE OR REPLACE FUNCTION handle_new_user() RETURNS trigger AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name) VALUES (NEW.id, NEW.email);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION is_trip_member(t uuid) RETURNS boolean AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.trip_members m
    WHERE m.trip_id = t AND m.user_id = auth.uid()
  );
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION join_trip_by_code(code text) RETURNS uuid AS $$
DECLARE t uuid;
BEGIN
  SELECT id INTO t FROM public.trips WHERE invite_code = upper(code);
  IF t IS NULL THEN RAISE EXCEPTION 'INVALID_CODE'; END IF;
  INSERT INTO public.trip_members (trip_id, user_id) VALUES (t, auth.uid())
    ON CONFLICT (trip_id, user_id) DO NOTHING;
  RETURN t;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
