"""第二批：饭点偏好四档（profiles.meal_pace）和吃哪几顿（profiles.meals_enabled）。

早一点 11:00 / 17:00、还行 12:30 / 18:30、晚一点 14:00 / 20:00；随缘 = 之前的逻辑，一点不改。
"""

from dataclasses import replace
from datetime import date

import pytest

from app.graph.models import (
    MEAL_PACE_TARGETS,
    MealWindows,
    TripContext,
    load_fixture,
    meal_windows,
    to_min,
)
from app.graph.nodes import MEAL_TRANSFER_MIN, _simulate
from app.graph.persist import trip_to_ctx
from app.graph.pipeline import plan_itinerary
from evals.run import day_missed_meals

START_DATES = [date(2026, 10, 5), date(2026, 10, 7), date(2026, 10, 10)]  # 周一 / 周三 / 周六
TRIP = {
    "id": "t1",
    "destination_city": "成都",
    "start_date": "2026-10-06",
    "end_date": "2026-10-08",
    "base_lat": 30.657,
    "base_lng": 104.066,
}


def ctx(meals: MealWindows, start=START_DATES[0], pace="balanced", **kw) -> TripContext:
    _, meta = load_fixture("chengdu")
    base = meta["default_base"]
    return TripContext(
        trip_id="t1",
        city="成都",
        start_date=start,
        days=3,
        pace=pace,
        base_lat=base["lat"],
        base_lng=base["lng"],
        meals=meals,
        **kw,
    )


def plans(meals: MealWindows):
    pois, _ = load_fixture("chengdu")
    for start in START_DATES:
        for pace in ("chill", "balanced", "packed"):
            yield plan_itinerary(ctx(meals, start, pace), pois)


def test_flexible_is_the_old_constants():
    old = MealWindows()
    assert (old.lunch_earliest, old.lunch_latest) == (to_min("11:30"), to_min("13:00"))
    assert (old.lunch_soft_start, old.lunch_soft_end) == (to_min("11:00"), to_min("14:00"))
    assert (old.dinner_earliest, old.dinner_latest) == (to_min("17:30"), to_min("19:30"))
    assert (old.dinner_soft_start, old.dinner_required_end) == (to_min("17:00"), to_min("20:30"))
    assert meal_windows("flexible", None) == old
    assert meal_windows(None, None) == old
    assert meal_windows("whatever", None) == old


@pytest.mark.parametrize("pace", list(MEAL_PACE_TARGETS))
def test_each_tier_puts_meals_in_its_window(pace):
    """每档：饭点落在这一档的窗口里；整天都在玩的日子午饭晚饭都有，eval 的漏餐是 0。"""
    lunch_t, dinner_t = (to_min(t) for t in MEAL_PACE_TARGETS[pace])
    mw = meal_windows(pace, None)
    for p in plans(mw):
        assert not p.violations
        for d in p.days:
            seats = {k: s for k, s, _ in d.meals}
            assert set(seats) == {"lunch", "dinner"}, (pace, d.day_index)
            assert mw.lunch_soft_start <= seats["lunch"] <= mw.lunch_soft_end + MEAL_TRANSFER_MIN
            assert mw.dinner_soft_start <= seats["dinner"] <= mw.dinner_latest + MEAL_TRANSFER_MIN
            # 离目标时间不远：晚饭 -30 / +60 分钟，午饭 -30 / +105 分钟（被长景点拖着走）
            assert -30 <= seats["dinner"] - dinner_t <= 60
            assert -30 <= seats["lunch"] - lunch_t <= 105
            assert day_missed_meals(d, mw) == 0


def test_late_tier_dinner_fits_default_day_end():
    """「晚一点」晚饭 20:00–21:00 正好压到默认的 21:00 结束：一定排得进，而且是硬约束。"""
    mw = meal_windows("late", None)
    for p in plans(mw):
        for d in p.days:
            dinner = [(s, e) for k, s, e in d.meals if k == "dinner"]
            assert dinner and dinner[0][1] <= to_min("21:00")


def test_tiers_differ_from_each_other():
    """档位真的改变了饭点：早一点的晚饭比晚一点的早两个多小时。"""
    seats = {}
    for pace in MEAL_PACE_TARGETS:
        p = next(plans(meal_windows(pace, None)))
        seats[pace] = [s for d in p.days for k, s, _ in d.meals if k == "dinner"]
    assert max(seats["early"]) < min(seats["normal"])
    assert max(seats["normal"]) < min(seats["late"])


def test_dinner_required_follows_tier():
    """一个景点都没有，16:00–19:00 的一天：早一点（17:00 吃）必须有晚饭，晚一点（20:00）不强求。"""
    early = _simulate((), ctx(meal_windows("early", None), daily_start="16:00"), 0)
    assert early is not None and [k for k, _, _ in early[1]] == ["dinner"]
    late = replace(ctx(meal_windows("late", None)), daily_start="16:00", daily_end="19:00")
    sim = _simulate((), late, 0)
    assert sim is not None and sim[1] == []


# ---- 吃哪几顿 ----------------------------------------------------------------------


def test_lunch_off():
    mw = meal_windows(None, ["breakfast", "dinner"])  # 早饭比赛前不排，忽略
    for p in plans(mw):
        for d in p.days:
            assert {k for k, _, _ in d.meals} == {"dinner"}
            assert day_missed_meals(d, mw) == 0


def test_dinner_off_is_not_a_hard_constraint():
    mw = meal_windows("late", ["lunch"])
    for p in plans(mw):
        assert not p.violations
        assert all({k for k, _, _ in d.meals} == {"lunch"} for d in p.days)
        assert all(d.items for d in p.days)


def test_no_meals():
    for p in plans(meal_windows(None, [])):
        assert all(d.meals == [] for d in p.days)


# ---- 读库 ----------------------------------------------------------------------------


def test_trip_to_ctx_reads_meal_preferences():
    c = trip_to_ctx(TRIP, {"meal_pace": "late", "meals_enabled": ["breakfast", "lunch"]})
    assert c.meals.dinner_earliest == to_min("20:00")
    assert c.meals.lunch and not c.meals.dinner


def test_trip_to_ctx_before_migration():
    """migration 015 还没跑：profiles 行里没有这两个 key → 随缘，两顿都排。"""
    c = trip_to_ctx(TRIP, {"pace": "chill", "interests": []})
    assert c.meals == MealWindows()
    assert trip_to_ctx(TRIP, None).meals == MealWindows()
