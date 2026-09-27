"""Task 1.10 验收：成都 3 天 × 3 景点，开放时间不冲突。"""

import asyncio
from datetime import date, timedelta

from app.graph.models import POI, load_fixture
from app.graph.nodes import validate_constraints
from app.graph.pipeline import chengdu_demo_ctx, generate, plan_itinerary

MONDAY = date(2026, 10, 5)


def _plan(start=MONDAY):
    pois, _ = load_fixture("chengdu")
    return plan_itinerary(chengdu_demo_ctx(start), pois)


def test_fixture_has_15_pois_with_provider_fields():
    pois, _ = load_fixture("chengdu")
    assert len(pois) == 15
    assert all(isinstance(p, POI) and p.provider == "amap" for p in pois)


def test_three_days_three_items_each():
    plan = _plan()
    assert len(plan.days) == 3
    assert [len(d.items) for d in plan.days] == [3, 3, 3]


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
    assert plan.meta["prompt"] == "format_reason@v1"
