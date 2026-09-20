from fastapi import FastAPI

app = FastAPI(title="Wander List Agent")


@app.get("/health")
async def health() -> dict:
    return {"status": "ok", "version": "0.1.0"}


# Phase 2 起：LangGraph 编排的 router 挂在这里，挂进 backend 的同一个 Cloud Run 服务
# （见 docs/design/backend/architecture.md 的 Monorepo 结构）
