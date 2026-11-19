"""数据库映射：trip/profile → ctx，Plan → itinerary_items 行，agent_runs → status。"""

from datetime import UTC, date, datetime, timedelta

import pytest

from app.graph.models import load_fixture
from app.graph.persist import (
    PlanningError,
    fixture_for_city,
    plan_to_item_rows,
    run_status,
    trip_to_ctx,
)
from app.graph.pipeline import chengdu_demo_ctx, plan_itinerary

TRIP = {
    "id": "0789ee4f-058b-41c8-8b91-167f0e083cb6",
    "owner_id": "6c5ae630-f3b1-462c-9f94-77851288a1cc",
    "destination_city": "成都",
    "start_date": "2026-10-05",
    "end_date": "2026-10-07",
    "base_lat": None,
    "base_lng": None,
    "dest_lat": None,
    "dest_lng": None,
}


def test_trip_to_ctx_uses_profile_and_falls_back_to_fixture_base():
    _, meta = load_fixture("chengdu")
    profile = {"pace": "chill", "interests": ["attraction"], "daily_start": "08:30:00"}
    ctx = trip_to_ctx(TRIP, profile, meta)
    assert ctx.days == 3
    assert ctx.items_per_day == 2
    assert ctx.daily_start == "08:30"
    assert ctx.daily_end == "21:00"
    assert (ctx.base_lat, ctx.base_lng) == (
        meta["default_base"]["lat"],
        meta["default_base"]["lng"],
    )


def test_trip_base_takes_priority():
    _, meta = load_fixture("chengdu")
    ctx = trip_to_ctx({**TRIP, "base_lat": 30.1, "base_lng": 104.1}, None, meta)
    assert (ctx.base_lat, ctx.base_lng) == (30.1, 104.1)
    assert ctx.pace == "balanced"


def test_unsupported_city():
    with pytest.raises(PlanningError) as e:
        fixture_for_city("东京")
    assert e.value.code == "UNSUPPORTED_CITY"


def test_item_rows_match_schema():
    pois, _ = load_fixture("chengdu")
    plan = plan_itinerary(chengdu_demo_ctx(date(2026, 10, 5)), pois)
    rows = plan_to_item_rows(plan, "itin-1")

    allowed = {
        "itinerary_id",
        "day_index",
        "sort_order",
        "kind",
        "title",
        "poi_id",
        "lat",
        "lng",
        "start_time",
        "end_time",
        "duration_min",
        "needs_reservation",
        "needs_ticket",
        "opening_hours",
        "ticket_price_cents",
        "rating",
        "booking_url",
        "notes",
    }
    assert all(set(r) <= allowed for r in rows)
    assert all(r["kind"] in {"poi", "meal"} for r in rows)
    assert sum(r["kind"] == "poi" for r in rows) == sum(len(d.items) for d in plan.days)

    # itinerary_items.day_index 从 1 开始（schema.md），A 的行程页按 dayIndex - 1 算日期
    assert {r["day_index"] for r in rows} == {1, 2, 3}
    for day in (1, 2, 3):
        day_rows = [r for r in rows if r["day_index"] == day]
        assert [r["sort_order"] for r in day_rows] == list(range(len(day_rows)))
        starts = [r["start_time"] for r in day_rows]
        assert starts == sorted(starts)


def test_run_status_mapping():
    now = datetime(2026, 9, 24, 12, 0, tzinfo=UTC)
    fresh = (now - timedelta(minutes=1)).isoformat()
    stale = (now - timedelta(minutes=10)).isoformat()
    assert run_status({"success": True}, now) == "succeeded"
    assert (
        run_status({"success": False, "error_code": "running", "created_at": fresh}, now)
        == "running"
    )
    assert (
        run_status({"success": False, "error_code": "running", "created_at": stale}, now)
        == "failed"
    )
    assert run_status({"success": False, "error_code": "UNSUPPORTED_CITY"}, now) == "failed"


def test_all_item_rows_have_identical_keys_for_bulk_insert():
    """PostgREST 批量插入要求所有行 key 一致，否则整批 400。"""
    pois, _ = load_fixture("chengdu")
    plan = plan_itinerary(chengdu_demo_ctx(date(2026, 10, 5)), pois)
    rows = plan_to_item_rows(plan, "itin-1")
    assert any(r["kind"] == "meal" for r in rows)
    keysets = {frozenset(r) for r in rows}
    assert len(keysets) == 1
    for r in rows:
        assert r["needs_reservation"] in (True, False)
        assert r["needs_ticket"] in (True, False)
