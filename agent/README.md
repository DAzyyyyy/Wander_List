# agent

FastAPI + LangGraph 服务，C 负责。`app/graph/` 放 LangGraph 节点，`app/llm/` 放模型路由，`app/api/` 放对外路由，`evals/` 放 Phase 6 的评估用例（见 `docs/design/agent/agent-design.md`）。

Phase 0 只要求 `/health` 能跑通；约束求解、LangGraph 工作流从 Phase 2 开始接。

## 本地跑 hello world

```bash
cd agent
python3 -m venv .venv && source .venv/bin/activate
pip install -e .
cp .env.example .env   # 填 B 发的 SUPABASE_URL，其他 key 后面再填
uvicorn app.main:app --reload --port 8001
curl http://localhost:8001/health   # {"status":"ok","version":"0.1.0"}
```

`agent` 和 `backend` 都跑 FastAPI，比赛期间建议合成一个 Cloud Run 服务两个 router（见 `docs/design/backend/architecture.md`），本地开发各自起在不同端口即可。
