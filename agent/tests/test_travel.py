"""11-20 真机测试：景点 11:39 结束、午餐 11:39 开始，中间零分钟；800 米只算 7 分钟，像瞬移。

- 路程：走路（4.5 km/h + 5 分钟）和坐车（25 km/h + 15 分钟）取更快的
- 去吃饭的路上留 MEAL_TRANSFER_MIN（餐厅在上一站 1km 内，排期时还不知道是哪家）
- 走路的段不算车费
"""

from datetime import date

from app.graph.models import load_fixture, to_min
from app.graph.nodes import MEAL_TRANSFER_MIN, _simulate, travel_min, walkable
from app.graph.pipeline import plan_itinerary
from tests.test_dinner import ctx, poi

LAT, LNG = 30.66, 104.06
KM_PER_DEG_LAT = 111.2


def minutes_for(straight_km: float) -> int:
    return travel_min(LAT, LNG, LAT + straight_km / KM_PER_DEG_LAT, LNG)


def test_short_hops_are_not_instant():
    assert 10 <= minutes_for(0.5) <= 14  # 走过去
    assert 15 <= minutes_for(0.8) <= 20  # 恭王府 → 什刹海那种距离，原来只算 7 分钟
    assert 20 <= minutes_for(3) <= 26
    assert 40 <= minutes_for(10) <= 50  # 直线 10 公里（道路 13 公里），原来 36 分钟


def test_travel_time_grows_with_distance():
    times = [minutes_for(km) for km in (0, 0.3, 0.6, 1, 2, 5, 10, 20)]
    assert times == sorted(times)


def test_walk_or_ride_switches_around_one_km():
    assert walkable(0.5) and not walkable(2.0)


def test_meals_start_after_the_walk_from_the_previous_stop():
    pois, meta = load_fixture("chengdu")
    from app.graph.models import TripContext

    base = meta["default_base"]
    c = TripContext(
        trip_id=None, city="成都", start_date=date(2026, 10, 6), days=3,
        base_lat=base["lat"], base_lng=base["lng"],
    )  # fmt: skip
    plan = plan_itinerary(c, pois)
    checked = 0
    for day in plan.days:
        for _, start, _ in day.meals:
            before = [it.end_min for it in day.items if it.end_min <= start]
            if before:
                assert start - max(before) >= MEAL_TRANSFER_MIN
                checked += 1
    assert checked >= 3


def test_lunch_waits_instead_of_being_skipped_by_a_long_next_stop():
    """10:20 逛完一站、下一站 4 小时（会跨过整个午饭时段）：先等到 11:00 吃，不能一整天没午饭。"""
    short, long = poi("short", 60), poi("long", 240)
    sim = _simulate((short, long), ctx(start="09:15"), 0)
    assert sim is not None
    lunch = [(s, e) for k, s, e in sim[1] if k == "lunch"]
    assert lunch and lunch[0][0] <= to_min("11:30")
    assert sim[0][1].start_min >= lunch[0][1]
