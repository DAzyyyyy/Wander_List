from fastapi import FastAPI

app = FastAPI(title="Wander List Backend")


@app.get("/health")
async def health() -> dict:
    return {"status": "ok", "version": "0.1.0"}


# Task 1.6 起：trips_router / search_router 挂在这里，agent 的 router 由 C 挂进来，同一个服务
