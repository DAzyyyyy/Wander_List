"""Task 2.10 estimate_budget：四段预算（交通 / 住宿 / 门票 / 餐饮）+ 人均。

写进 itineraries.est_total_cents / est_breakdown，A 的预算预览卡（ios/src/features/itinerary/estimate.ts）
按 {transport, lodging, tickets, food} 四个 key 读，金额是整数分、行程币种。

是粗估，不是报价：
- 两家 Provider 都不给门票价、餐厅人均（2026-10 实测），用下面的常见价位表；
  POI 自己带 ticket_price_cents 时优先用。
- 市内交通按路线粗估；城际交通和住宿只有用户确认/保存后才计入。
- 内部统一按人民币算，trip.currency 不是 CNY 时按 CNY_TO 粗略换算（App 建 trip 目前固定传 CNY）。

不调 LLM、不调网络：纯函数，和排期一样确定性。
"""

from __future__ import annotations

import math
from dataclasses import asdict, dataclass

from app.graph.models import Plan
from app.graph.nodes import road_km, walkable

# ---- 参考价位（人民币，分）。key：国家代码，"*" 是其他海外 -----------------------------------
# 餐饮：每人每顿
MEAL_PER_PERSON = {
    "CN": {"breakfast": 3_000, "lunch": 6_000, "dinner": 9_000},
    "JP": {"breakfast": 5_000, "lunch": 9_000, "dinner": 16_000},
    "*": {"breakfast": 6_000, "lunch": 12_000, "dinner": 20_000},
}
# 门票：需购票、但 Provider 没给票价时每人按这个算
TICKET_PER_PERSON = {"CN": 6_000, "JP": 8_000, "*": 15_000}
# 市内交通：国内打车（每车起步 + 每公里），4 人一车；海外按公共交通每人每段
TAXI_FLAG, TAXI_PER_KM, PEOPLE_PER_CAR = 1_400, 260, 4
TRANSIT_PER_PERSON_LEG = {"JP": 1_500, "*": 2_000}

# 1 元人民币 ≈ 多少外币（粗估，只用于 trip.currency 不是 CNY 的情况）
CNY_TO = {
    "CNY": 1.0,
    "JPY": 21.0,
    "USD": 0.14,
    "EUR": 0.13,
    "GBP": 0.11,
    "KRW": 190.0,
    "THB": 5.0,
    "SGD": 0.19,
    "HKD": 1.1,
}

# 最低预算：餐饮按 60%、市内交通按一半，再加用户已确认的城际交通和住宿。
MIN_FOOD_RATIO, MIN_TRANSPORT_RATIO = 0.6, 0.5
# 硬约束：估算超过预算这么多算超支（agent-design.md）
OVER_BUDGET_RATIO = 1.1


@dataclass
class BudgetEstimate:
    transport: int
    lodging: int | None
    tickets: int
    food: int
    total: int
    per_person: int
    currency: str
    local_transport: int
    intercity_transport: int | None
    intercity_transport_source: str | None
    lodging_source: str | None

    def breakdown(self) -> dict:
        """写进 itineraries.est_breakdown 的形状（A 的 estimate.ts 读这四个 key）。"""
        d = asdict(self)
        return {
            **{k: d[k] for k in ("transport", "lodging", "tickets", "food")},
            "local_transport": d["local_transport"],
            "intercity_transport": d["intercity_transport"],
            "intercity_transport_source": d["intercity_transport_source"],
            "lodging_source": d["lodging_source"],
            "complete": d["intercity_transport"] is not None and d["lodging"] is not None,
        }


def _table(table: dict, country: str):
    return table.get(country) or table["*"]


def trip_country(trip: dict) -> str:
    if trip.get("market") == "domestic":
        return "CN"
    return (trip.get("destination_country") or "CN").upper()


def _party(trip: dict) -> int:
    return max(int(trip.get("party_size") or 1), 1)


def _days(trip: dict, plan: Plan | None) -> int:
    if plan is not None:
        return len(plan.days)
    from datetime import date

    start, end = date.fromisoformat(trip["start_date"]), date.fromisoformat(trip["end_date"])
    return (end - start).days + 1


def _convert(cny_cents: float, currency: str) -> int:
    return round(cny_cents * CNY_TO.get(currency, 1.0))


def _leg_cost_cny(km: float, trip: dict) -> int:
    """一段路的车费（km 是道路公里数）。走路比坐车快的近距离不花钱。"""
    if walkable(km):
        return 0
    country = trip_country(trip)
    if country == "CN":
        cars = math.ceil(_party(trip) / PEOPLE_PER_CAR)
        return cars * round(TAXI_FLAG + TAXI_PER_KM * km)
    return _party(trip) * _table(TRANSIT_PER_PERSON_LEG, country)


def estimate_budget(plan: Plan, trip: dict) -> BudgetEstimate:
    country, party = trip_country(trip), _party(trip)
    currency = trip.get("currency") or "CNY"
    ctx = plan.ctx

    tickets = 0
    for day in plan.days:
        for it in day.items:
            if it.poi.ticket_price_cents:
                tickets += it.poi.ticket_price_cents * party  # Provider 给了票价就用（按行程币种）
            elif it.poi.needs_ticket:
                tickets += _convert(_table(TICKET_PER_PERSON, country) * party, currency)

    meal_price = _table(MEAL_PER_PERSON, country)
    food_cny = sum(meal_price.get(kind, 0) * party for d in plan.days for kind, _, _ in d.meals)

    transport_cny = 0
    for day in plan.days:
        lat, lng = ctx.base_lat, ctx.base_lng  # 从住处出发
        for it in day.items:
            transport_cny += _leg_cost_cny(road_km(lat, lng, it.poi.lat, it.poi.lng), trip)
            lat, lng = it.poi.lat, it.poi.lng
        if day.items:  # 每天最后一站回住处
            transport_cny += _leg_cost_cny(road_km(lat, lng, ctx.base_lat, ctx.base_lng), trip)

    raw_intercity = trip.get("intercity_transport_cents")
    intercity_transport = max(int(raw_intercity), 0) if raw_intercity is not None else None
    raw_lodging = trip.get("lodging_budget_cents")
    lodging = max(int(raw_lodging), 0) if raw_lodging is not None else None
    local_transport = _convert(transport_cny, currency)
    parts = {
        # Confirmed amounts are already stored in trip.currency; do not convert them again.
        "transport": local_transport + (intercity_transport or 0),
        "lodging": lodging,
        "tickets": tickets,
        "food": _convert(food_cny, currency),
    }
    total = sum(value for value in parts.values() if value is not None)
    return BudgetEstimate(
        **parts,
        total=total,
        per_person=total // party,
        currency=currency,
        local_transport=local_transport,
        intercity_transport=intercity_transport,
        intercity_transport_source=trip.get("intercity_transport_source"),
        lodging_source=trip.get("lodging_budget_source"),
    )


def min_budget_cents(trip: dict) -> int:
    """排行程之前就能算的「至少要多少钱」（行程币种，分）：预算比这还低就不用排了。"""
    country, party = trip_country(trip), _party(trip)
    days = _days(trip, None)
    meals = _table(MEAL_PER_PERSON, country)
    food = days * party * (meals["lunch"] + meals["dinner"]) * MIN_FOOD_RATIO
    # 市内交通：每天大约 4 段、每段约 20 分钟车程
    transport = days * 4 * _leg_cost_cny(20, trip) * MIN_TRANSPORT_RATIO
    confirmed_lodging = max(int(trip.get("lodging_budget_cents") or 0), 0)
    confirmed_intercity = max(int(trip.get("intercity_transport_cents") or 0), 0)
    return (
        _convert(food + transport, trip.get("currency") or "CNY")
        + confirmed_lodging
        + confirmed_intercity
    )


def budget_check(est: BudgetEstimate, trip: dict) -> dict:
    """和用户预算比：写进 node_timings，eval 统计「预算偏差」用。"""
    budget = trip.get("budget_cents")
    if not budget:
        return {"budget_cents": None}
    return {
        "budget_cents": budget,
        "over_ratio": round(est.total / budget, 3),
        "over_budget": est.total > budget * OVER_BUDGET_RATIO,
        "estimate_complete": est.lodging is not None and est.intercity_transport is not None,
    }
