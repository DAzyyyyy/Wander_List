"""eval 指标本身也要测：指标算错，before/after 就没有意义。"""

from datetime import date

from app.graph.models import DayPlan, PlannedItem, TripContext, load_fixture
from evals.run import day_missed_meals, day_wait_min

POI = load_fixture("chengdu")[0][0]
CTX = TripContext(trip_id=None, city="成都", start_date=date(2026, 10, 5), days=1)


def _item(order, start, end, travel):
    return PlannedItem(POI, 0, order, start, end, travel)


def test_wait_counts_time_before_opening():
    # 09:00 出发，通勤 10 分钟，09:10 到，10:00 才开始 → 等 50 分钟
    day = DayPlan(0, CTX.start_date, [_item(0, 600, 690, 10)], 10)
    assert day_wait_min(day, CTX) == 50


def test_wait_accounts_for_meal_before_travel():
    # 11:30 结束 → 午饭到 12:30 → 通勤 13 → 12:43 到，12:43 开始 → 不等
    day = DayPlan(
        0,
        CTX.start_date,
        [_item(0, 600, 690, 10), _item(1, 763, 823, 13)],
        23,
        meals=[("lunch", 690, 750)],
    )
    assert day_wait_min(day, CTX) == 50


def test_missed_lunch_detected():
    # 10:18–11:18，11:24–13:24：跨过整个午饭窗口却没吃饭
    day = DayPlan(0, CTX.start_date, [_item(0, 618, 678, 10), _item(1, 684, 804, 6)], 16)
    assert day_missed_meals(day) == 1
    day.meals = [("lunch", 678, 738)]
    assert day_missed_meals(day) == 0
