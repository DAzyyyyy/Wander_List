"""Task 2.10 estimate_budget：四段预算（交通 / 住宿 / 门票 / 餐饮）+ 人均。

写进 itineraries.est_total_cents / est_breakdown，A 的预算预览卡（ios/src/features/itinerary/estimate.ts）
按 {transport, lodging, tickets, food} 四个 key 读，金额是整数分、行程币种。

是粗估，不是报价：
- 两家 Provider 都不给门票价、餐厅人均（2026-10 实测），用下面的常见价位表；
  POI 自己带 ticket_price_cents 时优先用。
- 市内交通按路线粗估；比价页保存了城际机票 / 高铁预算时，再把用户确认的总价加进交通。
- 内部统一按人民币算，trip.currency 不是 CNY 时按 CNY_TO 粗略换算（App 建 trip 目前固定传 CNY）。

不调 LLM、不调网络：纯函数，和排期一样确定性。
"""

from __future__ import annotations

import math
from dataclasses import asdict, dataclass

from app.graph.models import Plan
from app.graph.nodes import CITY_SPEED_KMH, FIXED_OVERHEAD_MIN, travel_min

# ---- 参考价位（人民币，分）。key：国家代码，"*" 是其他海外 -----------------------------------
# 住宿：每间每晚，按 trips.lodging_pref（hotel / bnb / hostel / any）
LODGING_ROOM_NIGHT = {
    "CN": {"hostel": 12_000, "bnb": 30_000, "hotel": 45_000, "any": 35_000},
    "JP": {"hostel": 25_000, "bnb": 60_000, "hotel": 90_000, "any": 70_000},
    "*": {"hostel": 30_000, "bnb": 70_000, "hotel": 100_000, "any": 80_000},
}
# 餐饮：每人每顿
MEAL_PER_PERSON = {
    "CN": {"lunch": 6_000, "dinner": 9_000},
    "JP": {"lunch": 9_000, "dinner": 16_000},
    "*": {"lunch": 12_000, "dinner": 20_000},
}
# 门票：需购票、但 Provider 没给票价时每人按这个算
TICKET_PER_PERSON = {"CN": 6_000, "JP": 8_000, "*": 15_000}
# 市内交通：国内打车（每车起步 + 每公里），4 人一车；海外按公共交通每人每段
TAXI_FLAG, TAXI_PER_KM, PEOPLE_PER_CAR = 1_400, 260, 4
TRANSIT_PER_PERSON_LEG = {"JP": 1_500, "*": 2_000}
PEOPLE_PER_ROOM = 2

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

# 最低预算：最便宜的住宿、每顿按 60%、市内交通按一半、不买门票（「至少要这么多」）
MIN_FOOD_RATIO, MIN_TRANSPORT_RATIO = 0.6, 0.5
# 硬约束：估算超过预算这么多算超支（agent-design.md）
OVER_BUDGET_RATIO = 1.1


@dataclass
class BudgetEstimate:
    transport: int
    lodging: int
    tickets: int
    food: int
    total: int
    per_person: int
    currency: str

    def breakdown(self) -> dict:
        """写进 itineraries.est_breakdown 的形状（A 的 estimate.ts 读这四个 key）。"""
        d = asdict(self)
        return {k: d[k] for k in ("transport", "lodging", "tickets", "food")}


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


def lodging_cny(trip: dict, nights: int, pref: str | None = None) -> int:
    rooms = math.ceil(_party(trip) / PEOPLE_PER_ROOM)
    rates = _table(LODGING_ROOM_NIGHT, trip_country(trip))
    return nights * rooms * rates.get(pref or trip.get("lodging_pref") or "any", rates["any"])


def _leg_cost_cny(minutes: int, trip: dict) -> int:
    country = trip_country(trip)
    if country == "CN":
        # 反推 nodes.travel_min：分钟数里已经含绕行，按车速换回来就是道路公里数
        km = max(minutes - FIXED_OVERHEAD_MIN, 0) * CITY_SPEED_KMH / 60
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
        for it in day.items:
            transport_cny += _leg_cost_cny(it.travel_min_from_prev, trip)
        if day.items:  # 每天最后一站回住处
            last = day.items[-1].poi
            transport_cny += _leg_cost_cny(
                travel_min(last.lat, last.lng, ctx.base_lat, ctx.base_lng), trip
            )

    nights = max(len(plan.days) - 1, 0)
    intercity_transport = max(int(trip.get("intercity_transport_cents") or 0), 0)
    parts = {
        # intercity_transport_cents 已经按 trip.currency 保存，不再做人民币换算。
        "transport": _convert(transport_cny, currency) + intercity_transport,
        "lodging": _convert(lodging_cny(trip, nights), currency),
        "tickets": tickets,
        "food": _convert(food_cny, currency),
    }
    total = sum(parts.values())
    return BudgetEstimate(**parts, total=total, per_person=total // party, currency=currency)


def min_budget_cents(trip: dict) -> int:
    """排行程之前就能算的「至少要多少钱」（行程币种，分）：预算比这还低就不用排了。"""
    country, party = trip_country(trip), _party(trip)
    days = _days(trip, None)
    nights = max(days - 1, 0)
    meals = _table(MEAL_PER_PERSON, country)
    food = days * party * (meals["lunch"] + meals["dinner"]) * MIN_FOOD_RATIO
    # 市内交通：每天大约 4 段、每段约 20 分钟车程
    transport = days * 4 * _leg_cost_cny(20, trip) * MIN_TRANSPORT_RATIO
    lodging = lodging_cny(trip, nights, pref="hostel")
    return _convert(food + transport + lodging, trip.get("currency") or "CNY")


def budget_check(est: BudgetEstimate, trip: dict) -> dict:
    """和用户预算比：写进 node_timings，eval 统计「预算偏差」用。"""
    budget = trip.get("budget_cents")
    if not budget:
        return {"budget_cents": None}
    return {
        "budget_cents": budget,
        "over_ratio": round(est.total / budget, 3),
        "over_budget": est.total > budget * OVER_BUDGET_RATIO,
    }
