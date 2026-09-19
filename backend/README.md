# backend

FastAPI 服务，B 负责。`app/` 是真实服务（Task 1.6 起接 JWT 中间件、trips/search 接口），`mock/` 是 Phase 0 交付给 A / D 的 Prism mock，两者不共享代码。

## 本地跑 hello world

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -e .
cp .env.example .env   # 填 B 发的 SUPABASE_URL / ANON_KEY，其他 key 后面再填
uvicorn app.main:app --reload --port 8000
curl http://localhost:8000/health   # {"status":"ok","version":"0.1.0"}
```

## mock server（Task 0.3）

**已经部署到 Cloud Run，固定公网地址，A / D 直接用这个，不用自己起本地 Prism：**
```
https://wander-mock-517387025881.us-east1.run.app
```

用 `Prefer: example=<name>` header 选中某个具名示例（比如 `chengdu` / `tokyo` / `invalid_expense`），不传则走 schema 动态生成。

需要临时改 `openapi.yaml` 再本地验证一下的话，还是可以照旧起本地 Prism：
```bash
bash mock/run.sh   # 读根目录 openapi.yaml，起在 localhost:4010
```
