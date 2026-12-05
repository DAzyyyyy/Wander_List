from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.chat import router as chat_router
from app.api.itinerary import router as itinerary_router
from app.api.rankings import router as rankings_router
from app.api.replan import router as replan_router
from app.api.weather import router as weather_router
from app.errors import install_error_handlers
from app.http_clients import close_all


@asynccontextmanager
async def lifespan(_app: FastAPI):
    yield
    await close_all()  # 共享连接池（Supabase / 高德 / Google）在实例退出时统一关闭


app = FastAPI(title="Wander List Agent", lifespan=lifespan)

# Browser frontends are explicitly listed; native clients do not send Origin.
# Qmuse（比赛方创作平台）给每个作品分配的子域名不固定，且预览运行时实际用的
# 域名（比如 renderstatic.qmuse.pub）和地址栏显示的域名可能不是同一个，所以
# 用正则放行整个 qmuse.pub 域，不要只写死当前这一个具体子域。
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "https://wanderlist-web-gamma.vercel.app",
        "https://wanderlist-umber.vercel.app",
    ],
    allow_origin_regex=r"https://([a-zA-Z0-9-]+\.)*qmuse\.pub",
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept"],
)

install_error_handlers(app)

app.include_router(itinerary_router, prefix="/api")
app.include_router(replan_router, prefix="/api")
app.include_router(rankings_router, prefix="/api")
app.include_router(chat_router, prefix="/api")
app.include_router(weather_router, prefix="/api")


@app.get("/health")
async def health() -> dict:
    return {"status": "ok", "version": "0.1.0"}


# Phase 1：agent 作为独立的 Cloud Run 服务部署，暂不并入 backend。原因：
# 1. agent 和 backend 的 Python 包都叫 app，backend 无法直接 import agent 的代码；
# 2. /api/itinerary/generate 先返回 202 再在后台生成，需要 --no-cpu-throttling，
#    单独部署只有 agent 需要这个配置，backend 保持默认更省钱。
# 是否合并见 docs/design/backend/architecture.md，后续和 B 一起决定。
