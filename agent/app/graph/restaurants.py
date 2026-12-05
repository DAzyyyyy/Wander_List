"""Task 2.9 insert_restaurants：给排好的午餐 / 晚餐配上真实餐厅。

排期（nodes._simulate）已经定好了每天几点吃饭；这里只负责「去哪吃」：
- 锚点：饭前最后一站（没有就用饭后第一站，再没有就用出发点）
- 搜索：Provider.nearby(锚点, 1km, restaurant, rating ≥ 4.3)；一个都没有再放宽到 2km、4.0 分，
  还没有再放宽到 3km（11-20：约 7% 的饭点只有「晚餐」两个字，没有具体地点）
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
EXTRA_WIDE_RADIUS_M = 3000
SEARCH_TIERS = (
    (RADIUS_M, MIN_RATING),
    (WIDE_RADIUS_M, WIDE_MIN_RATING),
    (EXTRA_WIDE_RADIUS_M, WIDE_MIN_RATING),
)
DEFAULT_REVIEWS = 100  # 高德没有评论数
MAX_CONCURRENT = 3
RETRY_DELAY_S = 0.8  # 搜索失败（多半是 QPS 限流）后等多久重试一次
# 正餐才算：10-25 线上实测选出了麦当劳、肯德基、奶咖、汤圆——评分高、离景点近，但不是一顿饭。
# 高德 typecode：0500 餐饮相关 / 0501 中餐厅 / 0502 外国餐厅 算；0503 快餐、0504 休闲餐饮、
# 0505 咖啡、0506 茶艺、0507 冷饮、0508 糕饼、0509 甜品 不算
AMAP_MEAL_PREFIXES = ("0500", "0501", "0502")
# Google primaryType：这些不算正餐（B 的 Provider 把 cafe / bakery 也归成 restaurant）
GOOGLE_NOT_A_MEAL = {
    "fast_food_restaurant",
    "cafe",
    "coffee_shop",
    "bakery",
    "dessert_shop",
    "ice_cream_shop",
    "bar",
    "tea_house",
    "juice_shop",
    "donut_shop",
    "sandwich_shop",
    "confectionery",
}
# 名字兜底：连锁快餐 / 饮品常被归进「中餐厅」「餐饮相关」
RESTAURANT_BLOCKLIST = (
    *NAME_BLOCKLIST,
    "奶茶",
    "咖啡",
    "奶咖",
    "茶饮",
    "甜品",
    "便利店",
    "食堂",
    "超市",
    "麦当劳",
    "肯德基",
    "必胜客",
    "德克士",
    "汉堡王",
    "华莱士",
    "赛百味",
    "星巴克",
    "瑞幸",
    "汤圆",
    # 奶茶 / 茶饮连锁（10-25 eval：三亚晚饭选成了霸王茶姬）
    "茶姬",
    "喜茶",
    "蜜雪",
    "古茗",
    "茶百道",
    "奈雪",
    "书亦",
    "沪上阿姨",
    "CHAGEE",
    "McDonald",
    "KFC",
    "Starbucks",
    "Burger King",
    "Subway",
)


def usable(p) -> bool:
    if p.provider == "amap":
        if not amap_typecode(p).startswith(AMAP_MEAL_PREFIXES):  # 主分类得是正餐（多值取第一个）
            return False
    elif p.category != "restaurant" or (p.raw or {}).get("primaryType") in GOOGLE_NOT_A_MEAL:
        return False
    return not any(w in p.name for w in RESTAURANT_BLOCKLIST)


def is_restaurant(p) -> bool:
    """餐厅榜里的店：高德看 typecode 05 开头（category 不可信，见 #63），Google 看 category。"""
    code = amap_typecode(p) if p.provider == "amap" else ""
    return code.startswith("05") if code else p.category == "restaurant"


def score(p) -> float:
    if p.rating is None:
        return 0.0
    reviews = p.review_count if p.review_count is not None else DEFAULT_REVIEWS
    return p.rating * math.log1p(max(reviews, 0))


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


PREFER_BOOST = 1.3  # 用户说了想吃的（parse_intent 的 food_keywords），名字对得上的加成


async def insert_restaurants(plan: Plan, provider, prefer: list[str] | None = None) -> dict:
    """原地给 plan.days[*].restaurants 填餐厅。返回 meta（写进 agent_runs.node_timings）。

    prefer：想吃的关键词（「火锅」），名字里带的优先；没有对得上的照常按评分选。
    """
    base = (plan.ctx.base_lat, plan.ctx.base_lng)
    meals = [(day, kind, s) for day in plan.days for kind, s, _ in day.meals]
    meta = {"meals": len(meals), "filled": 0, "widened": 0, "failed_searches": 0, "preferred": 0}
    prefer = [w for w in (prefer or []) if w]
    if not meals:
        return meta

    sem = asyncio.Semaphore(MAX_CONCURRENT)
    cache: dict[tuple, list] = {}  # 同一锚点、同一半径只搜一次（午餐晚餐常常锚在同一站附近）

    async def search(lat: float, lng: float, radius: int, min_rating: float) -> list:
        key = (round(lat, 4), round(lng, 4), radius, min_rating)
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
            cache[key] = [p for p in found if usable(p)]
        return cache[key]

    anchor_lists = [anchors_for(day, s, base) for day, _, s in meals]
    # 先并发把每顿饭主锚点 1km 的都搜了；选的时候按时间顺序，保证同一家不重复
    first = await asyncio.gather(
        *(search(lat, lng, RADIUS_M, MIN_RATING) for (lat, lng), *_ in anchor_lists)
    )
    used: set[tuple[str, str]] = set()
    for (day, kind, _), anchors, found in zip(meals, anchor_lists, first, strict=True):
        pick = _best(found, used, prefer)
        tries = [
            (a, tier)
            for a in anchors
            for tier in SEARCH_TIERS
            if (a, tier) != (anchors[0], SEARCH_TIERS[0])
        ]
        for (lat, lng), (radius, min_rating) in tries:
            if pick is not None:
                break
            pick = _best(await search(lat, lng, radius, min_rating), used, prefer)
            if pick is not None:
                meta["widened"] += 1
        if pick is None:
            continue
        used.add((pick.provider, pick.poi_id))
        if any(w in pick.name for w in prefer):
            meta["preferred"] += 1
        day.restaurants[kind] = to_agent_poi(pick, ["restaurant"])
        meta["filled"] += 1
    return meta


def _best(found: list, used: set[tuple[str, str]], prefer: list[str] | None = None):
    options = [p for p in found if (p.provider, p.poi_id) not in used]
    if not options:
        return None

    def weighted(p) -> float:
        liked = bool(prefer) and any(w in p.name for w in prefer)
        return score(p) * (PREFER_BOOST if liked else 1.0)

    return max(options, key=weighted)


def restaurant_pois(plan: Plan) -> list[POI]:
    """行程里用到的餐厅（写 poi_cache 用，封面图代理要查）。"""
    return [p for day in plan.days for p in day.restaurants.values()]
