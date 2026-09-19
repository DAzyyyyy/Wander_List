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

## 起 mock server（Task 0.3）

```bash
npx @stoplight/prism-cli mock ../openapi.yaml -p 4010
```
A 和 D 全程对着 `http://localhost:4010`（或部署后的公网地址）开发，不用等真后端。

用 `Prefer: example=<name>` header 选中某个具名示例（比如 `chengdu` / `tokyo` / `invalid_expense`），不传则走 schema 动态生成。

## Mock server（Cloud Run）

固定地址：https://wander-mock-517387025881.us-east1.run.app

`openapi.yaml` 更新后需要重新部署，在 repo 根目录执行：

```
cp openapi.yaml backend/mock/openapi.yaml
cd backend/mock
gcloud run deploy wander-mock --source . --project wander-list-2026 --region us-east1 --allow-unauthenticated --min-instances 0 --max-instances 2
```

注意：Dockerfile 里的 `-m false` 不能删。Prism 的 multiprocess 模式在镜像的 Node 版本下会启动崩溃。
部署需要 GCP project `wander-list-2026` 的权限，找 Jocelyn 开。
