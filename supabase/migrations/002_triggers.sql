-- 通用 updated_at 维护函数，挂在每张带 updated_at 的表上（见 003_tables.sql）
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 新用户注册后自动建 profiles 行，避免"注册成功但 profile 没建出来"的中间态
-- SECURITY DEFINER：函数体在函数属主权限下执行，才能在 auth.users 触发时写 profiles
CREATE OR REPLACE FUNCTION handle_new_user() RETURNS trigger AS $$
BEGIN
  INSERT INTO profiles (id, display_name) VALUES (NEW.id, NEW.email);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_user();
