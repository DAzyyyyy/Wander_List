"""第二批：第一天几点到、最后一天几点走（trips.inbound_arrival_time / outbound_departure_time）。

规则（和对话 prompt v3 第 3 条一致）：第一天从「到达 + 1 小时」开始排，最后一天在「出发 − 1.5 小时」前结束。
生成时写可见的「抵达 / 离开」卡，之后 replan / 对话靠卡片认这一天的时间范围。
fixture 行程排得比较满，这里不写死每天几个景点、哪个景点在第几天。
"""

from dataclasses import replace
from datetime import date

from app.graph.day_window import apply_windows
from app.graph.models import TripContext, load_fixture, to_min
from app.graph.nodes import validate_constraints
from app.graph.persist import ARRIVE_PREFIX, LEAVE_PREFIX, plan_to_item_rows, trip_to_ctx
from app.graph.pipeline import plan_itinerary
from app.graph.replan import day_ctx

TUESDAY = date(2026, 10, 6)
TRIP = {
    "id": "t1",
    "destination_city": "成都",
    "start_date": "2026-10-06",
    "end_date": "2026-10-08",
    "base_lat": 30.657,
    "base_lng": 104.066,
}


def ctx(arrive=None, leave=None, pace="balanced", days=3) -> TripContext:
    _, meta = load_fixture("chengdu")
    base = meta["default_base"]
    return TripContext(
        trip_id="t1",
        city="成都",
        start_date=TUESDAY,
        days=days,
        pace=pace,
        base_lat=base["lat"],
        base_lng=base["lng"],
        arrive_at=arrive,
        leave_at=leave,
    )


def plan(c: TripContext):
    pois, _ = load_fixture("chengdu")
    return plan_itinerary(c, pois)


def kinds(day) -> set[str]:
    return {k for k, _, _ in day.meals}


# ---- 每天的时间范围 ----------------------------------------------------------------


def test_window_narrows_only_first_and_last_day():
    c = ctx(arrive="15:00", leave="12:00")
    assert c.window(0) == (to_min("16:00"), to_min("21:00"))
    assert c.window(1) == (to_min("09:00"), to_min("21:00"))
    assert c.window(2) == (to_min("09:00"), to_min("10:30"))


def test_window_one_day_trip_uses_both():
    c = ctx(arrive="10:00", leave="18:30", days=1)
    assert c.window(0) == (to_min("11:00"), to_min("17:00"))


def test_window_never_widens_the_daily_range():
    """08:00 到 → 9:00 开始，和默认一样；23:00 走 → 21:30 结束，还是按每天 21:00。"""
    c = ctx(arrive="07:30", leave="23:00")
    assert c.window(0)[0] == to_min("09:00")
    assert c.window(2)[1] == to_min("21:00")


def test_window_clamps_past_midnight():
    c = ctx(arrive="23:30", leave="01:00")
    assert c.first_day_start == "23:59"
    assert c.last_day_end == "00:00"
    p = plan(c)  # 那两天排不了东西，但生成不能崩
    assert not p.days[0].items and not p.days[-1].items
    assert not validate_constraints(p)


# ---- 排期 ----------------------------------------------------------------------------


def test_afternoon_arrival_has_only_evening_sights_and_dinner():
    """15:00 到：第一天 16:00 以后才有景点，午饭过了时间不排，晚饭一定有。"""
    for pace in ("chill", "balanced", "packed"):
        p = plan(ctx(arrive="15:00", pace=pace))
        day1 = p.days[0]
        assert all(it.start_min >= to_min("16:00") for it in day1.items), pace
        assert kinds(day1) == {"dinner"}, pace
        assert not p.violations


def test_noon_flight_keeps_last_morning_without_lunch():
    """12:00 的航班：最后一天 10:30 前结束，只排上午，不排午饭（也不排晚饭）。"""
    for pace in ("chill", "balanced", "packed"):
        p = plan(ctx(leave="12:00", pace=pace))
        last = p.days[-1]
        assert all(it.end_min <= to_min("10:30") for it in last.items), pace
        assert all(e <= to_min("10:30") for _, _, e in last.meals), pace
        assert "lunch" not in kinds(last), pace
        assert not p.violations


def test_late_morning_arrival_still_gets_lunch():
    p = plan(ctx(arrive="11:00"))
    day1 = p.days[0]
    assert all(it.start_min >= to_min("12:00") for it in day1.items)
    assert {"lunch", "dinner"} <= kinds(day1)


def test_evening_flight_skips_dinner_when_day_ends_before_it():
    """19:00 的航班 → 17:30 前结束：晚饭时段不在范围里，不强求（也不排出 17:30 以后的饭）。"""
    p = plan(ctx(leave="19:00"))
    last = p.days[-1]
    assert all(e <= to_min("17:30") for _, _, e in last.meals)
    assert all(it.end_min <= to_min("17:30") for it in last.items)


def test_times_that_do_not_narrow_change_nothing():
    """早上 7:30 到、晚上 23:00 走：时间范围和默认一样，排期也要逐字节一样。
    （两个都为空时和改动前逐字节一致，交付前用 fixture 的 30 个行程对比过。）"""
    for pace in ("chill", "balanced", "packed"):
        before = plan(ctx(pace=pace)).to_dict()
        after = plan(ctx(arrive="07:30", leave="23:00", pace=pace)).to_dict()
        before.pop("meta"), after.pop("meta")
        assert before == after


def test_validate_flags_items_after_departure():
    p = plan(ctx())
    late = replace(p.ctx, leave_at="12:00")  # 排的时候没有航班，复查时有：最后一天肯定超
    p.ctx = late
    codes = {(v.code, v.day_index) for v in validate_constraints(p)}
    assert ("EXCEEDS_DAY_END", 2) in codes


# ---- 读库 / 写库 --------------------------------------------------------------------------


def test_trip_to_ctx_reads_postgres_time_columns():
    c = trip_to_ctx(
        {**TRIP, "inbound_arrival_time": "15:00:00", "outbound_departure_time": "12:00:00"}, None
    )
    assert (c.arrive_at, c.leave_at) == ("15:00", "12:00")
    assert (c.first_day_start, c.last_day_end) == ("16:00", "10:30")


def test_trip_to_ctx_without_new_columns():
    """migration 015 还没跑：trips 行里根本没有这两个 key。"""
    c = trip_to_ctx(TRIP, None)
    assert c.arrive_at is None and c.leave_at is None
    assert c.window(0) == (to_min("09:00"), to_min("21:00"))


def test_generated_rows_have_arrive_and_leave_cards():
    p = plan(ctx(arrive="15:00", leave="12:00"))
    rows = plan_to_item_rows(p, "itin-1")
    day1 = sorted((r for r in rows if r["day_index"] == 1), key=lambda r: r["sort_order"])
    day3 = sorted((r for r in rows if r["day_index"] == 3), key=lambda r: r["sort_order"])
    assert day1[0]["kind"] == "transit" and day1[0]["title"] == f"{ARRIVE_PREFIX}成都"
    assert day1[0]["start_time"] == "16:00" and "15:00" in day1[0]["notes"]
    assert day3[-1]["kind"] == "transit" and day3[-1]["title"] == f"{LEAVE_PREFIX}成都"
    assert day3[-1]["start_time"] == "10:30" and "12:00" in day3[-1]["notes"]
    assert not any(r["kind"] == "transit" for r in rows if r["day_index"] == 2)
    assert len({frozenset(r) for r in rows}) == 1  # PostgREST 批量插入：每行的 key 一样


def test_no_cards_without_times():
    rows = plan_to_item_rows(plan(ctx()), "itin-1")
    assert not any(r["kind"] == "transit" for r in rows)


def test_replan_reads_generated_cards():
    """生成写的卡 → replan 的 day_ctx 认出同样的时间范围；apply_windows 之后不再叠 trips 字段。"""
    c = ctx(arrive="15:00", leave="12:00")
    rows = plan_to_item_rows(plan(c), "itin-1")
    loaded = apply_windows(c, {})
    assert loaded.arrive_at is None and loaded.leave_at is None
    day1 = [r for r in rows if r["day_index"] == 1]
    day3 = [r for r in rows if r["day_index"] == 3]
    assert day_ctx(day1, loaded).daily_start == "16:00"
    assert day_ctx(day3, loaded).daily_end == "10:30"


def test_weekday_and_weekend_preferences_respect_flight_bounds():
    from datetime import date

    from app.graph.models import TripContext, to_min

    ctx = TripContext(trip_id=None, city='Test', start_date=date(2026, 11, 27), days=3,
                      weekday_window=('08:00', '20:00'), weekend_window=('10:00', '22:00'),
                      arrive_at='09:00', leave_at='18:00')
    assert ctx.window(0) == (to_min('10:00'), to_min('20:00'))
    assert ctx.window(1) == (to_min('10:00'), to_min('22:00'))
    assert ctx.window(2) == (to_min('10:00'), to_min('16:30'))


def test_special_interest_places_use_early_and_evening_windows():
    from app.graph.models import meal_windows
    from app.graph.nodes import _simulate
    from tests.test_dinner import ctx, poi

    c = ctx()
    c.interests = ['sunrise_beach', 'bar']
    c.meals = meal_windows(None, ['breakfast', 'lunch', 'dinner'])
    beach, bar = poi('beach', 60), poi('bar', 60)
    beach.tags, bar.tags = ['sunrise_beach'], ['bar']
    result = _simulate((beach, bar), c, 0)
    assert result is not None
    items, meals, _ = result
    assert items[0].start_min < 8 * 60
    assert items[1].start_min >= 18 * 60
    breakfast = next(m for m in meals if m[0] == 'breakfast')
    assert items[0].end_min <= breakfast[1]
    assert any(m[0] == 'dinner' and (m[2] <= items[1].start_min or m[1] >= items[1].end_min) for m in meals)


def test_special_interest_never_overrides_explicit_window_or_arrival():
    from app.graph.nodes import _simulate
    from tests.test_dinner import ctx, poi

    c = ctx()
    c.interests = ['sunrise_beach']
    c.weekday_window = ('09:00', '21:00')
    beach = poi('beach', 60)
    beach.tags = ['sunrise_beach']
    assert _simulate((beach,), c, 0) is None
    c.weekday_window = None
    c.arrive_at = '09:00'
    assert _simulate((beach,), c, 0) is None
