"""GET /api/rankings（Task 3.3）：景点 / 餐厅榜单，给 A 的 3.8 榜单页用。

返回的 POI 都会写进 poi_cache（provider, poi_id），「加入行程」直接调 replan 的 insert，
封面图代理（/api/photos）也查得到。

怎么搜（2026-10-24 用真实数据诊断后定的，见 PR 描述）：
- 高德：不带关键词搜「风景名胜」拿到的是乡镇寺庙和小广场，带「热门景点」「5A景区」才是
  大熊猫基地、锦里、青城山这些；餐厅不带关键词会混进酒店，用「美食」。
  高德不给评论数，排序先看景点等级（typecode：世界遗产 / 国家级 > 其他风景名胜 > 公园广场），
  同级再看评分。
- Google：中文城市名「东京」只搜到 1 个结果，换成英文城市名（ENGLISH_CITY）。
  按 rating × ln(1 + review_count) 排，评论少的高分店不会排到最前。
- 分类：B 的高德 Provider 把所有 POI 的 category 都判成 attraction（v5 的 type 字段是中文
  文本，不是编码），这里改用 raw.typecode 的第一个编码判断；Google 已经按 includedType
  搜过，不再按 category 过滤（东京塔会被标成 shopping）。

缓存：带关键词的搜索 B 的 CachingPOIProvider 不读也不写缓存，所以这里自己做两件事：
1. 进程内缓存排好的榜单 24 小时（计划要求的 24 小时）；
2. 结果写进 poi_cache（category=NULL、ignore-duplicates，和生成行程时的写法一致）。
"""

from __future__ import annotations

import asyncio
import logging
import math
import time
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, Query

from app.api.itinerary import (
    current_user,
    get_llm,
    get_poi_provider_factory,
    get_repo_factory,
)
from app.errors import AgentError
from app.graph.booking_flags import persist_flags, resolve_flags
from app.graph.candidates import (
    AMAP_HOT_KEYWORDS,
    GENERAL_LIMIT,
    amap_typecode,
    english_city,
    is_sight,
    poi_cache_rows,
    provider_name_for_trip,
)
from providers import ProviderError
from providers.models import POI as ProviderPOI

log = logging.getLogger(__name__)
router = APIRouter()

DEFAULT_REVIEWS = 100  # 高德没有评论数时的假定值；同一次请求只有一家 Provider，不影响相对顺序
MAX_LIMIT = 25
CACHE_TTL_S = 24 * 3600

# 高德每个 tab 搜哪些关键词（并发搜、按顺序合并去重）；Google 用 None = includedType 自带的查询
AMAP_KEYWORDS = {"attraction": AMAP_HOT_KEYWORDS, "restaurant": ("美食",)}
AMAP_TYPE_PREFIX = {"attraction": "11", "restaurant": "05"}
TOP_SCENIC = {"110201", "110202"}  # 世界遗产、国家级景点

# (provider, city, type) -> (写入时间, 排好序的完整列表)
_cache: dict[tuple[str, str, str], tuple[float, list[ProviderPOI]]] = {}


def tier(p: ProviderPOI) -> int:
    if p.provider != "amap":
        return 0
    code = amap_typecode(p)
    if code in TOP_SCENIC:
        return 2
    return 1 if code.startswith("1102") else 0  # 其他风景名胜 > 公园广场 / 未细分


def rank_score(p: ProviderPOI) -> float:
    if p.rating is None:
        return 0.0
    reviews = p.review_count if p.review_count is not None else DEFAULT_REVIEWS
    return p.rating * math.log1p(max(reviews, 0))


def _listable(p: ProviderPOI, category: str) -> bool:
    if p.provider == "amap" and not amap_typecode(p).startswith(AMAP_TYPE_PREFIX[category]):
        return False
    # 名字黑名单（停车场、售票处、暂停开放……、以「站」结尾）餐厅也适用
    return is_sight(p.model_copy(update={"category": "attraction"}))


def rank(pois: list[ProviderPOI], category: str) -> list[ProviderPOI]:
    seen: set[tuple[str, str]] = set()
    unique = []
    for p in pois:
        key = (p.provider, p.poi_id)
        if key not in seen and _listable(p, category):
            seen.add(key)
            unique.append(p)
    # sorted 是稳定排序：同级同分保持 Provider 返回的顺序（高德「热门景点」本身按热度）
    return sorted(unique, key=lambda p: (tier(p), rank_score(p)), reverse=True)


async def _search(provider, provider_name: str, city: str, category: str) -> list[ProviderPOI]:
    limit = GENERAL_LIMIT[provider_name]
    if provider_name == "amap":
        keywords = AMAP_KEYWORDS[category]
        results = await asyncio.gather(
            *(provider.search(city, category, kw, limit) for kw in keywords)
        )
        return [p for r in results for p in r]
    return await provider.search(english_city(city), category, None, limit)


async def _flag_ranked(repo_factory, llm, pois: list[ProviderPOI], city: str) -> None:
    repo = repo_factory()
    try:
        meta = await resolve_flags(repo, llm, pois, city)
        expires_at = (datetime.now(UTC) + timedelta(days=7)).isoformat()
        await persist_flags(repo, meta, city, expires_at)
    except Exception as e:  # noqa: BLE001 — 后台任务失败只是少个角标
        log.warning("rankings_flag_failed city=%s: %s", city, type(e).__name__)
    finally:
        await repo.aclose()


async def _write_poi_cache(repo, pois: list[ProviderPOI], city: str) -> None:
    try:
        expires_at = (datetime.now(UTC) + timedelta(days=7)).isoformat()
        await repo.cache_pois(poi_cache_rows(pois, city, expires_at))
    except Exception as e:  # noqa: BLE001 — 写失败不影响榜单本身，只是加入行程会 404
        log.warning("rankings_cache_write_failed city=%s: %s", city, type(e).__name__)


@router.get("/rankings")
async def rankings(
    city: Annotated[str, Query(min_length=1, max_length=50)],
    type: Annotated[Literal["attraction", "restaurant"], Query()],
    background: BackgroundTasks,
    user_id: Annotated[str, Depends(current_user)],
    repo_factory: Annotated[object, Depends(get_repo_factory)],
    poi_provider_factory: Annotated[object, Depends(get_poi_provider_factory)],
    llm: Annotated[object, Depends(get_llm)],
    limit: Annotated[int, Query(ge=1, le=MAX_LIMIT)] = 20,
    market: Annotated[Literal["domestic", "overseas"] | None, Query()] = None,
) -> dict:
    # domestic → 高德，overseas → Google；不传按国内（和 provider_name_for_trip 的默认一致）
    trip_like = {"market": market}
    provider_name = provider_name_for_trip(trip_like)
    city = city.strip()
    key = (provider_name, city, type)

    hit = _cache.get(key)
    if hit and time.monotonic() - hit[0] < CACHE_TTL_S:
        ranked = hit[1]
    else:
        repo = repo_factory()
        try:
            provider = poi_provider_factory(trip_like, repo)
            ranked = rank(await _search(provider, provider_name, city, type), type)
            await _write_poi_cache(repo, ranked, city)
        except (ProviderError, httpx.HTTPError) as e:
            # 之前这里只返回 504，线上看不到原因；把异常和它的 cause 都打出来
            # 只记异常类型：底层异常原文可能带请求头（之前就把 Google key 打进了日志）
            log.warning(
                "rankings_failed provider=%s city=%s type=%s: %s (cause: %s)",
                provider_name,
                city,
                type,
                e,
                type(e.__cause__).__name__ if e.__cause__ else None,
            )
            raise AgentError(
                504, "PROVIDER_TIMEOUT", "地图服务暂时不可用，稍后再试", retriable=True
            ) from e
        finally:
            await repo.aclose()
        if ranked:  # 空结果不缓存，下次重试
            _cache[key] = (time.monotonic(), ranked)
            # 需购票 / 需预约（Task 3.2）在响应之后判断，直接改缓存里的对象，
            # 下一次请求（24 小时内）就带着角标；同时写回 poi_cache
            background.add_task(_flag_ranked, repo_factory, llm, ranked, city)

    # raw 是 Provider 原始响应，只留档不给前端（见 providers/models.py）
    return {"items": [p.model_dump(mode="json", exclude={"raw"}) for p in ranked[:limit]]}


@router.get('/community/place-search')
async def community_place_search(
    city: Annotated[str, Query(min_length=1, max_length=50)],
    keyword: Annotated[str, Query(min_length=1, max_length=80)],
    user_id: Annotated[str, Depends(current_user)],
    repo_factory: Annotated[object, Depends(get_repo_factory)],
    poi_provider_factory: Annotated[object, Depends(get_poi_provider_factory)],
    market: Annotated[Literal['domestic', 'overseas'] | None, Query()] = None,
) -> dict:
    """Search individual curated stops and make their photos available to the proxy."""
    # 之前硬编码成 domestic：社区分享的海外行程（比如东京、巴黎）搜景点会一律走高德，
    # 查不到结果，照片一直显示占位图。跟 rankings() 一样改成按 market 走，不传按国内
    # （兼容还没传 market 的旧客户端），见 provider_name_for_trip 的默认规则。
    city, keyword = city.strip(), keyword.strip()
    if not city or not keyword:
        return {'items': []}
    trip_like = {'market': market}
    repo = repo_factory()
    try:
        provider = poi_provider_factory(trip_like, repo)
        places = await provider.search(city, 'any', keyword, 20)
        await _write_poi_cache(repo, places, city)
        return {'items': [p.model_dump(mode='json', exclude={'raw'}) for p in places]}
    except (ProviderError, httpx.HTTPError) as exc:
        raise AgentError(504, 'PROVIDER_TIMEOUT', '地图服务暂时不可用，稍后再试', retriable=True) from exc
    finally:
        await repo.aclose()
