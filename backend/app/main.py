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
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "https://wanderlist-web-gamma.vercel.app",
        "https://f00bj70u5d46.app.qmuse.pub",
    ],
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
