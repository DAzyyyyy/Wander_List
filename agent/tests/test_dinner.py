"""11-20 真机测试：有时没有晚饭；把景点删光后晚饭也跟着没了。

排期层的不变量：
- 这一天的时间范围覆盖 17:30–20:30 时，一定排晚饭；排不进的方案不可行（宁可少一站）
- 饭点和有没有景点无关：一个景点都没有也照常排午饭 / 晚饭
- 锁定 / 指定时间的站压在晚饭时段上：用户自己定的，不强求
"""

from datetime import date

from app.graph.models import POI, TripContext
from app.graph.nodes import _simulate, schedule_days

D = date(2026, 10, 6)  # 周二


def ctx(start="09:00", end="21:00") -> TripContext:
    return TripContext(
        trip_id=None,
        city="成都",
        start_date=D,
        days=1,
        base_lat=30.66,
        base_lng=104.06,
        daily_start=start,
        daily_end=end,
    )


def poi(pid: str, minutes: int, lat=30.661, lng=104.061, rating=4.5) -> POI:
    return POI.from_dict(
        {
            "provider": "fixture",
            "poi_id": pid,
            "name": pid,
            "category": "attraction",
            "lat": lat,
            "lng": lng,
            "rating": rating,
            "opening_hours": None,
            "avg_duration_min": minutes,
        }
    )


def kinds(sim) -> list[str]:
    return [k for k, _, _ in sim[1]]


def test_no_sights_still_gets_lunch_and_dinner():
    sim = _simulate((), ctx(), 0)
    assert sim is not None and kinds(sim) == ["lunch", "dinner"]


def test_afternoon_arrival_with_no_sights_keeps_dinner_only():
    """「下午 3 点才到，只保留晚饭」：景点删光，晚饭还在，午饭过了时间不排。"""
    sim = _simulate((), ctx(start="16:00"), 0)
    assert sim is not None and kinds(sim) == ["dinner"]


def test_last_stop_running_past_dinner_is_infeasible():
    # 13:00 开始的 7 小时景点，结束在 20:00 之后：吃不上晚饭 → 这个顺序不可行
    long_one = poi("long", 400)
    assert _simulate((long_one,), ctx(start="13:00"), 0) is None


def test_short_day_does_not_require_dinner():
    # 18:00 就要走：时间范围没覆盖到 20:30，不强求晚饭
    sim = _simulate((poi("a", 120),), ctx(end="18:00"), 0)
    assert sim is not None and "dinner" not in kinds(sim)


def test_pinned_stop_over_dinner_is_respected():
    show = poi("show", 120)
    sim = _simulate((show,), ctx(), 0, pinned={"show": (18 * 60, 20 * 60)})
    assert sim is not None and [i.start for i in sim[0]] == ["18:00"]


def test_scheduler_drops_a_stop_instead_of_dinner():
    """补位 / 长游玩时长把最后一站拖过 19:30 时，去掉一站，晚饭保留。"""
    pois = [poi(f"p{i}", 150, lat=30.66 + i * 0.002) for i in range(5)]
    c = ctx(start="10:00")
    c.pace = "packed"
    (day,) = schedule_days([pois], [], c)
    assert "dinner" in [k for k, _, _ in day.meals]
    assert len(day.items) < 5
