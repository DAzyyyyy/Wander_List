"""Task 2.9 insert_restaurants：给排好的午餐 / 晚餐配上真实餐厅。

排期（nodes._simulate）已经定好了每天几点吃饭；这里只负责「去哪吃」：
- 锚点：饭前最后一站（没有就用饭后第一站，再没有就用出发点）
- 搜索：Provider.nearby(锚点, 1km, restaurant, rating ≥ 4.3)；一个都没有再放宽到 2km、4.0 分
- 选法：rating × ln(1 + 评论数)，同一趟行程不重复去同一家
- 找不到就保持「午餐 / 晚餐」占位，不影响行程生成

餐厅就在上一站 1km 内，步行几分钟，算在 60 分钟用餐时间里，不改排期（见 nodes.MEAL_DURATION_MIN）。
不调 LLM；和 format_output、booking_flags 并发跑（pipeline.generate 的 on_planned）。
"""

from __future__ import annotations

import asyncio
import logging
import math

from app.graph.candidates import NAME_BLOCKLIST, amap_typecode, to_agent_poi
from app.graph.models import POI, DayPlan, Plan
from providers import ProviderError

log = logging.getLogger(__name__)

RADIUS_M, MIN_RATING = 1000, 4.3
WIDE_RADIUS_M, WIDE_MIN_RATING = 2000, 4.0
DEFAULT_REVIEWS = 100  # 高德没有评论数
MAX_CONCURRENT = 3
# 名字里带这些的不是正经吃饭的地方（茶饮、甜品、便利店、食堂……）
RESTAURANT_BLOCKLIST = (*NAME_BLOCKLIST, "奶茶", "咖啡", "茶饮", "甜品", "便利店", "食堂", "超市")


def usable(p) -> bool:
    if p.provider == "amap":
        if not amap_typecode(p).startswith("05"):  # 主分类不是餐饮（酒店|餐饮 这种多值也排除）
            return False
    elif p.category != "restaurant":
        return False
    return not any(w in p.name for w in RESTAURANT_BLOCKLIST)


def score(p) -> float:
    if p.rating is None:
        return 0.0
    reviews = p.review_count if p.review_count is not None else DEFAULT_REVIEWS
    return p.rating * math.log1p(max(reviews, 0))


def anchor_for(day: DayPlan, meal_start: int, base: tuple[float, float]) -> tuple[float, float]:
    before = [it for it in day.items if it.end_min <= meal_start]
    if before:
        return before[-1].poi.lat, before[-1].poi.lng
    after = [it for it in day.items if it.start_min >= meal_start]
    if after:
        return after[0].poi.lat, after[0].poi.lng
    return base


async def insert_restaurants(plan: Plan, provider) -> dict:
    """原地给 plan.days[*].restaurants 填餐厅。返回 meta（写进 agent_runs.node_timings）。"""
    base = (plan.ctx.base_lat, plan.ctx.base_lng)
    meals = [(day, kind, s) for day in plan.days for kind, s, _ in day.meals]
    meta = {"meals": len(meals), "filled": 0, "widened": 0, "failed_searches": 0}
    if not meals:
        return meta

    sem = asyncio.Semaphore(MAX_CONCURRENT)
    cache: dict[tuple, list] = {}  # 同一锚点、同一半径只搜一次（午餐晚餐常常锚在同一站附近）

    async def search(lat: float, lng: float, radius: int, min_rating: float) -> list:
        key = (round(lat, 4), round(lng, 4), radius, min_rating)
        if key not in cache:
            async with sem:
                try:
                    found = await provider.nearby(lat, lng, radius, "restaurant", min_rating)
                except Exception as e:  # noqa: BLE001 — 搜不到餐厅只是保持占位，不能拖垮生成
                    code = e.code if isinstance(e, ProviderError) else type(e).__name__
                    log.warning("insert_restaurants_search_failed: %s", code)
                    meta["failed_searches"] += 1
                    found = []
            cache[key] = [p for p in found if usable(p)]
        return cache[key]

    anchors = [anchor_for(day, s, base) for day, _, s in meals]
    # 先并发把 1km 的都搜了；选的时候按时间顺序，保证同一家不重复
    first = await asyncio.gather(*(search(lat, lng, RADIUS_M, MIN_RATING) for lat, lng in anchors))
    used: set[tuple[str, str]] = set()
    for (day, kind, _), (lat, lng), found in zip(meals, anchors, first, strict=True):
        pick = _best(found, used)
        if pick is None:
            pick = _best(await search(lat, lng, WIDE_RADIUS_M, WIDE_MIN_RATING), used)
            if pick is not None:
                meta["widened"] += 1
        if pick is None:
            continue
        used.add((pick.provider, pick.poi_id))
        day.restaurants[kind] = to_agent_poi(pick, ["restaurant"])
        meta["filled"] += 1
    return meta


def _best(found: list, used: set[tuple[str, str]]):
    options = [p for p in found if (p.provider, p.poi_id) not in used]
    return max(options, key=score) if options else None


def restaurant_pois(plan: Plan) -> list[POI]:
    """行程里用到的餐厅（写 poi_cache 用，封面图代理要查）。"""
    return [p for day in plan.days for p in day.restaurants.values()]
