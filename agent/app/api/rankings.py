"""GET /api/rankings（Task 3.3）：景点 / 餐厅榜单，给 A 的 3.8 榜单页用。

返回的 POI 都已在 poi_cache 里（provider, poi_id），所以「加入行程」可以直接调
replan 的 insert，封面图代理（/api/photos）也查得到。

数据：走 B 的 CachingPOIProvider.search(city, type, keyword=None)，和生成行程时的通用补位
搜索是同一个缓存键 (city, category)，生成过的城市基本都直接命中，不回源。
缓存 TTL 用 B 的默认 7 天（计划写的 24 小时）：评分一周内变化不大，而且同一个缓存键
生成行程那边已经按 7 天写，这里单独改短也只会让两边不一致。

排序：rating × ln(1 + review_count)，评论少的高分店不会排到最前。高德不返回评论数，
统一按 DEFAULT_REVIEWS 算，等价于只按评分排；没有评分的排最后，同分保持 Provider 原顺序。
"""

from __future__ import annotations

import math
from typing import Annotated, Literal

import httpx
from fastapi import APIRouter, Depends, Query

from app.api.itinerary import current_user, get_poi_provider_factory, get_repo_factory
from app.errors import AgentError
from app.graph.candidates import GENERAL_LIMIT, is_sight, provider_name_for_trip
from providers import ProviderError
from providers.models import POI as ProviderPOI

router = APIRouter()

DEFAULT_REVIEWS = 100  # 高德没有评论数时的假定值；同一次请求只有一家 Provider，不影响相对顺序
MAX_LIMIT = 25  # 两家单次搜索的上限是 25 / 20，再大也拿不到更多


def rank_score(p: ProviderPOI) -> float:
    if p.rating is None:
        return 0.0
    reviews = p.review_count if p.review_count is not None else DEFAULT_REVIEWS
    return p.rating * math.log1p(max(reviews, 0))


def _listable(p: ProviderPOI, category: str) -> bool:
    """分类要对；名字黑名单（停车场、售票处、暂停开放……、以「站」结尾）餐厅也适用。"""
    return p.category == category and is_sight(p.model_copy(update={"category": "attraction"}))


def rank(pois: list[ProviderPOI], category: str, limit: int) -> list[ProviderPOI]:
    seen: set[tuple[str, str]] = set()
    unique = []
    for p in pois:
        key = (p.provider, p.poi_id)
        if key not in seen and _listable(p, category):
            seen.add(key)
            unique.append(p)
    return sorted(unique, key=rank_score, reverse=True)[:limit]  # sorted 是稳定排序


@router.get("/rankings")
async def rankings(
    city: Annotated[str, Query(min_length=1, max_length=50)],
    type: Annotated[Literal["attraction", "restaurant"], Query()],
    user_id: Annotated[str, Depends(current_user)],
    repo_factory: Annotated[object, Depends(get_repo_factory)],
    poi_provider_factory: Annotated[object, Depends(get_poi_provider_factory)],
    limit: Annotated[int, Query(ge=1, le=MAX_LIMIT)] = 20,
    market: Annotated[Literal["domestic", "overseas"] | None, Query()] = None,
) -> dict:
    # domestic → 高德，overseas → Google；不传按国内（和 provider_name_for_trip 的默认一致）
    trip_like = {"market": market}
    provider_name = provider_name_for_trip(trip_like)
    repo = repo_factory()
    try:
        provider = poi_provider_factory(trip_like, repo)
        found = await provider.search(city.strip(), type, None, GENERAL_LIMIT[provider_name])
    except ProviderError as e:
        raise AgentError(
            504, "PROVIDER_TIMEOUT", "地图服务暂时不可用，稍后再试", retriable=True
        ) from e
    except httpx.HTTPError as e:  # poi_cache 读写失败（B 的缓存层直接 raise_for_status）
        raise AgentError(504, "PROVIDER_TIMEOUT", "榜单暂时拿不到，稍后再试", retriable=True) from e
    finally:
        await repo.aclose()

    # raw 是 Provider 原始响应，只留档不给前端（见 providers/models.py）
    return {"items": [p.model_dump(mode="json", exclude={"raw"}) for p in rank(found, type, limit)]}
