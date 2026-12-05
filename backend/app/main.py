from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.expenses import router as expenses_router
from app.api.photos import router as photos_router
from app.api.search import router as search_router
from app.api.trips import router as trips_router
from app.errors import APIError, api_error_handler, unhandled_error_handler
from providers.errors import ProviderError

app = FastAPI(title="Wander List Backend")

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


app.add_exception_handler(APIError, api_error_handler)
app.add_exception_handler(ProviderError, api_error_handler)
app.add_exception_handler(Exception, unhandled_error_handler)

app.include_router(trips_router, prefix="/api")
app.include_router(expenses_router, prefix="/api")
app.include_router(search_router, prefix="/api")
app.include_router(photos_router, prefix="/api")
# agent 的 router 由 C 挂进来，同一个服务


@app.get("/health")
async def health() -> dict:
    return {"status": "ok", "version": "0.1.0"}
