"""POI 封面图代理：A 在 Task 3.4 卡片交互里提的缺口——`providers/google.py` 故意把
`photo_url` 留空（Google Photos (New) 媒体接口要把 API key 拼进 URL 才能取图，直接把
共用 key 返回给客户端会泄露），这个接口替代那个空字段。

设计：查 poi_cache 拿到那条 POI 当时存的 raw 响应，从里面找 Google 的 photo resource
name，拿 GOOGLE_PLACES_KEY 去 Google 换一次重定向目标（Google 的 media 接口默认就是
302 到一个不需要 key 的 CDN 图片 URL），再把那个目标地址转发给客户端——我们的 key 只在
服务端用一次，永远不会出现在返回给客户端的任何 URL 里。高德的 photo_url 本来就是公开
链接，直接透传不用额外请求。

已知限制：查不到 poi_cache 里的记录就 404。只有 search() 走过 CachingPOIProvider 的
POI 才会被写进 poi_cache（见 providers/cache.py），nearby() / 过期 7 天之后的 POI 这里
拿不到图——这条链路要补全是 Agent 生成行程时要不要把选中的 POI 也写一份 poi_cache，
不是这个接口能单独解决的，开场群里提了一句。
"""

from typing import Literal

import httpx
from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse, RedirectResponse, Response

from app.auth import current_user
from app.config import get_settings
from app.errors import APIError
from app.supabase_client import get_supabase

router = APIRouter(tags=["Photos"])

_GOOGLE_MEDIA_BASE = "https://places.googleapis.com/v1"


@router.get("/photos/{provider}/{poi_id}", response_class=RedirectResponse)
async def get_poi_photo(
    provider: str,
    poi_id: str,
    w: int = 480,
    format: Literal["redirect", "json"] = "redirect",
    user_id: str = Depends(current_user),
    supabase: httpx.AsyncClient = Depends(get_supabase),
) -> Response:
    resp = await supabase.get(
        "/poi_cache",
        params={
            "provider": f"eq.{provider}",
            "poi_id": f"eq.{poi_id}",
            "select": "payload",
            "limit": "1",
        },
    )
    resp.raise_for_status()
    rows = resp.json()
    if not rows:
        raise APIError("NOT_FOUND", "没有这个 POI 的缓存记录，拿不到封面图", status_code=404)

    payload = rows[0]["payload"]
    raw = payload.get("raw") or {}

    if provider == "amap":
        photo_url = payload.get("photo_url")
        if not photo_url:
            raise APIError("NOT_FOUND", "这个 POI 没有封面图", status_code=404)
        target = photo_url
    elif provider == "google":
        photos = raw.get("photos") or []
        if not photos:
            raise APIError("NOT_FOUND", "这个 POI 没有封面图", status_code=404)
        photo_name = photos[0]["name"]
        target = await _resolve_google_photo_url(photo_name, w)
    else:
        raise APIError("NOT_FOUND", f"不认识的 provider: {provider}", status_code=404)

    if format == "json":
        return JSONResponse({"url": target}, headers={"Cache-Control": "private, no-store"})
    return RedirectResponse(target, status_code=302)


async def _resolve_google_photo_url(photo_name: str, max_width_px: int) -> str:
    """问 Google 这张照片实际存在哪，不跟着跳——跳过去那一下会在响应里带 key。"""
    settings = get_settings()
    media_url = f"{_GOOGLE_MEDIA_BASE}/{photo_name}/media"
    async with httpx.AsyncClient(follow_redirects=False) as client:
        resp = await client.get(
            media_url,
            params={"maxWidthPx": max_width_px, "key": settings.google_places_key},
            timeout=5.0,
        )
    if resp.status_code in (301, 302, 303, 307, 308):
        location = resp.headers.get("location")
        if location:
            return location
    raise APIError(
        "PROVIDER_TIMEOUT", "Google Photos 接口没有返回预期的重定向", status_code=504, retriable=True
    )
