"""Task 2.9 insert_restaurants：给排好的早餐 / 午餐 / 晚餐配上真实餐厅。

排期（nodes._simulate）已经定好了每天几点吃饭；这里只负责「去哪吃」：
- 锚点：饭前最后一站 → 饭后第一站 → 出发点，依次找（见 anchors_for）
- 搜索：Provider.nearby(锚点, 1km, restaurant, rating ≥ 4.3)；不够再放宽到 2km、4.0 分，再到 3km
- 挑哪家：meal_rules（12-15 起所有挑餐厅的地方共用）——合不合这一顿、饮食忌口、营业时间、
  离前后景点 3km 内、同一趟不重复去同一个品牌，再按评分排序
- 找不到就保持「早餐 / 午餐 / 晚餐」占位，不影响行程生成（宁可空着，不配一家不合适的）

餐厅就在前后景点附近，算在 60 分钟用餐时间里，不改排期（见 nodes.MEAL_DURATION_MIN）。
不调 LLM；和 format_output、booking_flags 并发跑（pipeline.generate 的 on_planned）。
"""

from __future__ import annotations

import asyncio
import logging

from app.graph.candidates import amap_typecode, to_agent_poi
from app.graph.meal_rules import (  # noqa: F401 — 老的 import 路径：chat / replan / 测试还在用
    AMAP_MEAL_PREFIXES,
    DEFAULT_REVIEWS,
    GOOGLE_NOT_A_MEAL,
    PREFER_BOOST,
    RESTAURANT_BLOCKLIST,
    MealNeeds,
    brand_key,
    cuisine_key,
    is_meal_place,
    rank_restaurants,
    score,
    suits_kind,
)
from app.graph.models import POI, DayPlan, Plan
from providers import ProviderError

log = logging.getLogger(__name__)

RADIUS_M, MIN_RATING = 1000, 4.3
WIDE_RADIUS_M, WIDE_MIN_RATING = 2000, 4.0
EXTRA_WIDE_RADIUS_M = 3000
SEARCH_TIERS = (
    (RADIUS_M, MIN_RATING),
    (WIDE_RADIUS_M, WIDE_MIN_RATING),
    (EXTRA_WIDE_RADIUS_M, WIDE_MIN_RATING),
)
MAX_CONCURRENT = 3
RETRY_DELAY_S = 0.8  # 搜索失败（多半是 QPS 限流）后等多久重试一次
def usable(p, kind: str | None = None) -> bool:
    """是一顿饭的店、合这一顿（kind=None：不知道哪顿，只排除明显不是饭的）。细则见 meal_rules。"""
    return is_meal_place(p, kind) and suits_kind(p, kind)


def is_restaurant(p) -> bool:
    """餐厅榜里的店：高德看 typecode 05 开头（category 不可信，见 #63），Google 看 category。"""
    code = amap_typecode(p) if p.provider == "amap" else ""
    return code.startswith("05") if code else p.category == "restaurant"


def anchors_for(
    day: DayPlan, meal_start: int, base: tuple[float, float]
) -> list[tuple[float, float]]:
    """这顿饭可以在哪附近找：饭前最后一站 → 饭后第一站 → 出发点（去重，按顺序试）。

    高德 /v5/place/around 只按距离返回最近的 10 家（没传 page_size），放宽半径拿到的还是同一批；
    同一天早饭、午饭常锚在同一站，最近那几家被早饭用掉、剩下的又多是咖啡 / 快餐被过滤，
    这顿饭就只剩「午餐」两个字（12-04 厦门 Day 2）。换个锚点才能拿到另一批餐厅。
    """
    before = [it for it in day.items if it.end_min <= meal_start]
    after = [it for it in day.items if it.start_min >= meal_start]
    stops = ([before[-1].poi] if before else []) + ([after[0].poi] if after else [])
    out: list[tuple[float, float]] = []
    for a in [(p.lat, p.lng) for p in stops] + [base]:
        if a not in out and a != (0.0, 0.0):
            out.append(a)
    return out or [base]


def anchor_for(day: DayPlan, meal_start: int, base: tuple[float, float]) -> tuple[float, float]:
    return anchors_for(day, meal_start, base)[0]


def neighbors(day: DayPlan, start: int, end: int) -> tuple[tuple[float, float], ...]:
    """这顿饭前后的景点坐标：餐厅不能离它们都太远（meal_rules.NEAR_STOP_KM）。"""
    before = [it for it in day.items if it.end_min <= start]
    after = [it for it in day.items if it.start_min >= end]
    stops = ([before[-1].poi] if before else []) + ([after[0].poi] if after else [])
    return tuple((p.lat, p.lng) for p in stops)


async def insert_restaurants(plan: Plan, provider, prefer: list[str] | None = None) -> dict:
    """原地给 plan.days[*].restaurants 填餐厅。返回 meta（写进 agent_runs.node_timings）。

    prefer：想吃的关键词（「火锅」），名字里带的优先；没有对得上的照常按评分选。
    """
    ctx = plan.ctx
    base = (ctx.base_lat, ctx.base_lng)
    meals = [(day, kind, s, e) for day in plan.days for kind, s, e in day.meals]
    meta = {"meals": len(meals), "filled": 0, "widened": 0, "failed_searches": 0, "preferred": 0}
    prefer = [w for w in (prefer or []) if w]
    if not meals:
        return meta

    sem = asyncio.Semaphore(MAX_CONCURRENT)
    cache: dict[tuple, list] = {}

    async def search(lat: float, lng: float, radius: int, min_rating: float) -> list:
        key = (round(lat, 5), round(lng, 5), radius, min_rating)
        if key not in cache:
            async with sem:
                found = None
                for attempt in range(2):
                    try:
                        found = await provider.nearby(lat, lng, radius, "restaurant", min_rating)
                        break
                    except Exception as e:  # noqa: BLE001 — 搜不到餐厅只是保持占位，不能拖垮生成
                        code = e.code if isinstance(e, ProviderError) else type(e).__name__
                        log.warning(
                            "insert_restaurants_search_failed: %s attempt=%d", code, attempt + 1
                        )
                        if attempt == 0 and isinstance(e, ProviderError) and e.retriable:
                            # 9 顿饭并发搜，高德个人 key 的 QPS 一满就报错（Provider 内部 0.5s 重试一次也常常还在限流）；
                            # 再隔一会儿重试一次。其他错误（没这个能力、参数错）重试也没用，直接放弃
                            await asyncio.sleep(RETRY_DELAY_S)
                        else:
                            break
                if found is None:
                    meta["failed_searches"] += 1
                    found = []
                cache[key] = found
        return cache[key]

    anchor_lists = [anchors_for(day, s, base) for day, _, s, _ in meals]
    # 先并发把每顿饭主锚点 1km 的都搜了；选的时候按时间顺序，保证同一家 / 同一个品牌不重复
    first = await asyncio.gather(
        *(search(lat, lng, RADIUS_M, MIN_RATING) for (lat, lng), *_ in anchor_lists)
    )
    used_ids: set[str] = set()
    used_brands: set[str] = set()
    cuisines: dict[int, set[str]] = {}
    for (day, kind, s, e), anchors, found in zip(meals, anchor_lists, first, strict=True):
        needs = MealNeeds(
            kind=kind,
            diet=tuple(ctx.diet),
            prefer=tuple(prefer),
            when=(day.date, s, e),
            near=neighbors(day, s, e),
            same_day_cuisines=frozenset(cuisines.get(day.day_index, ())),
            used_ids=frozenset(used_ids),
            used_brands=frozenset(used_brands),
        )
        pick = _first(rank_restaurants(found, needs))
        tries = [
            (a, tier)
            for a in anchors
            for tier in SEARCH_TIERS
            if (a, tier) != (anchors[0], SEARCH_TIERS[0])
        ]
        for (lat, lng), (radius, min_rating) in tries:
            if pick is not None:
                break
            pick = _first(rank_restaurants(await search(lat, lng, radius, min_rating), needs))
            if pick is not None:
                meta["widened"] += 1
        if pick is None:
            continue
        used_ids.add(pick.poi_id)
        used_brands.add(brand_key(pick.name))
        c = cuisine_key(pick)
        if c is not None:
            cuisines.setdefault(day.day_index, set()).add(c)
        if any(w in pick.name for w in prefer):
            meta["preferred"] += 1
        day.restaurants[kind] = to_agent_poi(pick, ["restaurant"])
        meta["filled"] += 1
    return meta


def _first(ranked: list):
    return ranked[0] if ranked else None


def restaurant_pois(plan: Plan) -> list[POI]:
    """行程里用到的餐厅（写 poi_cache 用，封面图代理要查）。"""
    return [p for day in plan.days for p in day.restaurants.values()]
