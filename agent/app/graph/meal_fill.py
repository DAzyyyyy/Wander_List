"""改完行程后，给只写了「午餐 / 晚餐」、没有具体地点的饭点补一家餐厅。

11-20 真机测试：replan / 对话新插入的饭点行只有时间和标题，不会去找餐厅
（只有 meal_override 和对话的「加晚饭」会找）；生成时附近找不到餐厅的那约 7% 也一直是占位。
这里对受影响的那几天统一补一次：
- 锚点和换餐厅一样（meal_anchor：饭前最后一站 → 饭后第一站 → 出发点）
- 搜索档位和生成一样：1km / 4.3 分 → 2km / 4.0 分 → 3km / 4.0 分
- 挑哪家和生成同一套规则（meal_rules）：合这一顿、忌口、营业时间、离前后景点 3km 内、
  行程里还没有的店和品牌；找不到就保持占位，不报错

不调 LLM；每个占位最多 3 次 nearby（CachingPOIProvider 有缓存），没有占位时一次都不搜。
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime, timedelta

from app.graph.candidates import poi_cache_rows, to_agent_poi
from app.graph.meal_rules import MealNeeds, brand_key, rank_restaurants
from app.graph.models import TripContext, to_min
from app.graph.persist import MEAL_TITLE, meal_kind, restaurant_meal_values
from app.graph.replan import day_rows, meal_anchor, meal_neighbors, poi_rows, used_restaurants
from app.graph.restaurants import SEARCH_TIERS

log = logging.getLogger(__name__)


def placeholder_meals(rows: list[dict]) -> list[dict]:
    """没有选餐厅的午餐 / 晚餐行（标题就是「午餐」「晚餐」）。"""
    return [
        r
        for r in rows
        if r["kind"] == "meal"
        and not r.get("poi_id")
        and r.get("start_time")
        and r.get("title") in MEAL_TITLE.values()
    ]


def needs_fill(rows_before: list[dict], inserts: list[dict], deletes: list[str], day: int) -> bool:
    """写库前就能判断要不要补：这一天原来有占位（且没被删），或者这次新插了占位饭点。

    没有占位时不用再读一次库，replan 不多花时间。
    """
    gone = set(deletes)
    if any(r["id"] not in gone for r in placeholder_meals(day_rows(rows_before, day))):
        return True
    return any(
        r.get("kind") == "meal" and not r.get("poi_id") and r.get("day_index") == day
        for r in inserts
    )


async def fill_meal_restaurants(
    repo, provider, rows: list[dict], days: set[int], ctx: TripContext
) -> list[str]:
    """rows 是整个行程的最新行。返回补上了餐厅的行 id。地图服务出错只记日志。"""
    ids, brands = used_restaurants(rows)
    used, used_brands = set(ids), set(brands)
    filled: list[str] = []
    new_pois = []
    for day in sorted(days):
        rs = day_rows(rows, day)
        for row in placeholder_meals(rs):
            pick = await _pick(provider, rs, row, ctx, day - 1, used, used_brands)
            if pick is None:
                continue
            used.add(pick.poi_id)
            used_brands.add(brand_key(pick.name))
            before = [r for r in poi_rows(rs) if r["sort_order"] < row["sort_order"]]
            values = restaurant_meal_values(
                meal_kind(row["title"]), pick, before[-1]["title"] if before else None
            )
            await repo.update_item(row["id"], values)
            filled.append(row["id"])
            new_pois.append(pick)
    if new_pois:
        try:
            expires_at = (datetime.now(UTC) + timedelta(days=7)).isoformat()
            await repo.cache_pois(poi_cache_rows(new_pois, ctx.city, expires_at))
        except Exception:
            log.exception("meal_fill_cache_failed")
    return filled


async def _pick(
    provider,
    rs: list[dict],
    row: dict,
    ctx: TripContext,
    day0: int,
    used: set[str],
    used_brands: set[str],
):
    lat, lng = meal_anchor(rs, row, ctx)
    s, e = to_min(row["start_time"][:5]), to_min(row["end_time"][:5])
    needs = MealNeeds(
        kind=meal_kind(row["title"]),
        diet=tuple(ctx.diet),
        when=(ctx.start_date + timedelta(days=day0), s, e),
        near=meal_neighbors(rs, row),
        used_ids=frozenset(used),
        used_brands=frozenset(used_brands),
    )
    for radius, min_rating in SEARCH_TIERS:
        try:
            found = await provider.nearby(lat, lng, radius, "restaurant", min_rating)
        except Exception as exc:  # noqa: BLE001 — 补不上就保持占位
            log.warning("meal_fill_search_failed: %s", type(exc).__name__)
            return None
        ranked = rank_restaurants(found, needs)
        if ranked:
            return to_agent_poi(ranked[0], ["restaurant"])
    return None
