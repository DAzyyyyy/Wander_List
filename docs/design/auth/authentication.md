# Wander List — Authentication

## 选型
Supabase Auth（邮箱 + 密码 / 手机号 OTP；Apple Sign-In 作为可选加分项）。
理由：RLS 直接吃 `auth.uid()`，不需要自己写用户表和会话管理；Swift SDK 自带 keychain 持久化和 token 刷新。

## 注册流程（含 Pre-onboarding）
```
1. iOS: supabase.auth.signUp(email, password)
2. DB trigger: auth.users INSERT → 自动建一行 profiles（默认 pace='balanced'）
3. iOS: 跳 Pre-onboarding 问卷（3 步，不可跳过）
4. iOS: UPDATE profiles { pace, daily_start, daily_end, interests, diet, lodging_pref, onboarded_at: now() }
   （`onboarded_at` 为 NULL 表示还没做完问卷，根路由据此决定进 Onboarding 还是 Home）
5. 进 Home
```

DB trigger：
```sql
CREATE OR REPLACE FUNCTION handle_new_user() RETURNS trigger AS $$
BEGIN
  INSERT INTO profiles (id, display_name) VALUES (NEW.id, NEW.email);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_user();
```
> 用 trigger 而不是让 iOS 端插 profiles：避免"注册成功但 profile 没建出来"的中间态。

## 三端的 token 流转
```
iOS ──(Supabase JWT in Authorization: Bearer)──> Agent 服务 (Cloud Run / FastAPI)
                                                     │
                                                     └─ service_role key ──> Supabase Postgres
```
- **iOS 直连 Supabase**：读 trips / itinerary_items / expenses（RLS 保护）
- **iOS 调 Agent 服务**：生成 / 修改行程、比价。服务端调 Supabase 的 `/auth/v1/user` 校验 JWT，拿到 user_id，再用 service_role 写库
- **永远不要**把 `service_role_key` 放进 iOS 端

FastAPI 侧的依赖（`backend/app/auth.py`、`agent/app/db.py` 的 `verify_user`）：

> **不要用 `SUPABASE_JWT_SECRET` 本地验 HS256。** 这个项目签发的是 **ES256**（非对称）token，
> 见 `https://<project>.supabase.co/auth/v1/.well-known/jwks.json`。HS256 本地验签会把所有真实 token 拒掉，iOS 表现为「登录已过期」。

```python
async def current_user(authorization: str | None = Header(default=None)) -> str:
    token = ...  # 去掉 "Bearer "
    async with httpx.AsyncClient(base_url=settings.supabase_url,
                                 headers={"apikey": settings.supabase_anon_key}) as c:
        resp = await c.get("/auth/v1/user", headers={"Authorization": f"Bearer {token}"})
    if resp.status_code != 200:
        raise APIError("UNAUTHENTICATED", ..., status_code=401)
    return resp.json()["id"]
```
每个请求多一次网络调用（约 100ms）；以后要省可以换成 JWKS 本地验签（ES256）。
Supabase Auth 连不上时返回 503 + `retriable`，**不能返回 401**，否则 iOS 会把用户登出。

## iOS 会话
- `SupabaseClient` 单例注入到 Environment，不要在每个 View 里 new
- App 启动时 `auth.session` 恢复；`authStateChanges` 驱动根路由（Auth / Onboarding / Main 三个分支）
- 401 时统一由 `APIClient` 拦截并触发一次刷新，刷新失败才登出
