"""Task 1.10 验收：成都 3 天 × 3 景点，开放时间不冲突。"""

import asyncio
from datetime import date, timedelta

from app.graph.models import POI, load_fixture
from app.graph.nodes import cluster_by_geo, validate_constraints
from app.graph.pipeline import chengdu_demo_ctx, generate, plan_itinerary

MONDAY = date(2026, 10, 5)


def _plan(start=MONDAY):
    pois, _ = load_fixture("chengdu")
    return plan_itinerary(chengdu_demo_ctx(start), pois)


def test_fixture_has_15_pois_with_provider_fields():
    pois, _ = load_fixture("chengdu")
    assert len(pois) == 15
    assert all(isinstance(p, POI) and p.provider == "amap" for p in pois)


def test_three_days_at_least_three_items_each():
    plan = _plan()
    assert len(plan.days) == 3
    assert all(len(d.items) >= 3 for d in plan.days)


def test_afternoons_are_not_left_empty():
    """11-16 西安测试：每天 9 点到 12 点玩完，下午只剩饭。现在至少排到 FILL_UNTIL 附近。"""
    from app.graph.models import to_min
    from app.graph.nodes import FILL_UNTIL

    for pace in ("chill", "balanced", "packed"):
        pois, _ = load_fixture("chengdu")
        ctx = chengdu_demo_ctx(MONDAY)
        ctx.pace = pace
        plan = plan_itinerary(ctx, pois)
        for d in plan.days:
            assert d.items[-1].end_min >= to_min(FILL_UNTIL[pace]) - 60, (pace, d.day_index)


def test_chill_days_end_earlier_than_packed():
    ends = {}
    for pace in ("chill", "packed"):
        pois, _ = load_fixture("chengdu")
        ctx = chengdu_demo_ctx(MONDAY)
        ctx.pace = pace
        plan = plan_itinerary(ctx, pois)
        ends[pace] = sum(len(d.items) for d in plan.days)
    assert ends["chill"] < ends["packed"]


def test_shopping_interest_guarantees_one_shopping_stop_when_available():
    pois, _ = load_fixture("chengdu")
    ctx = chengdu_demo_ctx(MONDAY)
    ctx.days = 1
    ctx.pace = "chill"
    ctx.interests = ["shopping"]
    # 即使购物候选评分很低，也不能被所有高分名胜挤掉。
    for poi in pois:
        if poi.category == "shopping":
            poi.rating = 1.0
    clusters, _ = cluster_by_geo(pois, ctx)
    assert any(item.category == "shopping" for item in clusters[0])


def test_no_constraint_violations():
    plan = _plan()
    assert plan.violations == []
    assert validate_constraints(plan) == []


def test_every_visit_inside_opening_hours():
    for start in (MONDAY + timedelta(days=i) for i in range(7)):
        plan = _plan(start)
        for day in plan.days:
            for it in day.items:
                windows = it.poi.windows_on(day.date)
                assert windows, f"{it.poi.name} closed on {day.date}"
                assert any(o <= it.start_min and it.end_min <= c for o, c in windows)


def test_monday_closed_museums_not_on_monday():
    plan = _plan(MONDAY)
    monday = plan.days[0]
    closed_mon = {"fixture-cd-07", "fixture-cd-08"}
    assert not closed_mon & {it.poi.poi_id for it in monday.items}


def test_no_duplicate_pois_across_days():
    plan = _plan()
    ids = [it.poi.poi_id for d in plan.days for it in d.items]
    assert len(ids) == len(set(ids))


def test_deterministic():
    a, b = _plan().to_dict(), _plan().to_dict()
    assert a == b


def test_template_reasons_within_30_chars_without_llm():
    pois, _ = load_fixture("chengdu")
    plan = asyncio.run(generate(chengdu_demo_ctx(MONDAY), pois, llm=None))
    items = [it for d in plan.days for it in d.items]
    assert all(it.reason and len(it.reason) <= 30 for it in items)
    assert all(it.reason_source == "template" for it in items)
    assert plan.meta["prompt"] == "format_reason@v2"


def test_shopping_stop_survives_scheduling():
    """#99 只保证聚类选上一站购物；排期时砍景点 / 补位不能把它砍掉（第二批任务 3 验证）。
    商场评分故意压到 1.0：不靠评分，只靠「选了购物」。"""
    from dataclasses import replace

    for start in (MONDAY, MONDAY + timedelta(days=5)):
        for pace in ("chill", "balanced", "packed"):
            pois, _ = load_fixture("chengdu")
            pois = [replace(p, rating=1.0) if p.category == "shopping" else p for p in pois]
            ctx = chengdu_demo_ctx(start)
            ctx.pace, ctx.interests = pace, ["shopping"]
            plan = plan_itinerary(ctx, pois)
            assert any(it.poi.category == "shopping" for d in plan.days for it in d.items), pace
