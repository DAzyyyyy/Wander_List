"""用户明确要加一顿饭（对话「加午饭」「到了先吃饭」）：平时的饭点窗口过了也要排上。

12-01 真机反馈（北海道 4 天）：第一天中午落地，第一站 14:14 才开始，生成时没有午饭；
对话里说「day1 加午饭」回「这一天排不下午餐」。原因：加饭只会往排期本来留的饭点里填餐厅，
13:30 以后才开始玩的一天排期里根本没有午饭。

同时修：设了工作日 / 周末游玩时间（#114）的用户，抵达 / 离开卡、「全部往后推」不生效。
fixture 行程排得比较满，这里不写死去掉哪一站、每天几站。
"""

from __future__ import annotations

import uuid
from dataclasses import replace
from datetime import date

import pytest

from app.graph.day_window import apply_windows
from app.graph.intent import Intent, apply_to_profile
from app.graph.models import load_fixture, meal_windows, to_min
from app.graph.persist import plan_to_item_rows, trip_to_ctx
from app.graph.pipeline import chengdu_demo_ctx, plan_itinerary
from app.graph.replan import (
    FORCED_LUNCH_END,
    ReplanError,
    day_ctx,
    plan_meal_insert,
    plan_reflow,
)

TUESDAY = date(2026, 10, 6)
POIS, _ = load_fixture("chengdu")
RESTAURANT = replace(
    POIS[0],
    poi_id="r-test",
    name="测试餐厅",
    category="restaurant",
    lat=30.657,
    lng=104.066,
    rating=4.5,
    tags=["restaurant"],
    opening_hours=None,
)


def arrival_day(arrive: str, **ctx_changes):
    """按到达时间生成一个行程，返回 (第一天的行, replan 时用的 ctx)。"""
    ctx = replace(chengdu_demo_ctx(TUESDAY), arrive_at=arrive, **ctx_changes)
    rows = plan_to_item_rows(plan_itinerary(ctx, POIS), "itin")
    for i, r in enumerate(rows):
        r["id"] = str(uuid.UUID(int=i + 1))
        r["locked"] = False
    day1 = [r for r in rows if r["day_index"] == 1]
    return day1, day_ctx(day1, apply_windows(ctx, {}))


def lunch_values(ch):
    """改动里写成午餐的那一行（新插的，或者原来那行改的）。"""
    rows = [r for r in ch.inserts if r.get("kind") == "meal" and r["title"].startswith("午餐")]
    rows += [v for _, v in ch.updates if (v.get("title") or "").startswith("午餐")]
    assert len(rows) == 1
    return rows[0]


@pytest.mark.parametrize("arrive", ["12:30", "13:00", "13:30", "14:00"])
def test_add_lunch_after_midday_arrival(arrive):
    rows, ctx = arrival_day(arrive)
    assert not any(
        r["kind"] == "meal" and r["title"].startswith("午餐") for r in rows
    )  # 生成时没有

    ch = plan_meal_insert(rows, RESTAURANT, ctx, 0, "fixture", "itin", "lunch", make_room=True)

    lunch = lunch_values(ch)
    start = to_min(lunch["start_time"])
    day_start = to_min(ctx.daily_start)
    assert day_start <= start <= day_start + 30  # 到了先吃饭
    assert start <= FORCED_LUNCH_END + 15
    assert lunch["title"] == "午餐 · 测试餐厅"
    # 去掉的站在 deletes 里；留下的站都排在午饭之后、开始玩之后
    assert {r["id"] for r in ch.dropped} <= set(ch.deletes)
    moved = [v for _, v in ch.updates if "start_time" in v]
    assert all(to_min(v["start_time"]) >= start for v in moved if v.get("kind") != "meal")


def test_rankings_insert_does_not_silently_drop_stops():
    """餐厅榜「加入行程」没有 make_room：排不下就报错，不悄悄删景点。"""
    rows, ctx = arrival_day("12:30")
    with pytest.raises(ReplanError):
        plan_meal_insert(rows, RESTAURANT, ctx, 0, "fixture", "itin", "lunch")


def test_too_late_for_lunch_suggests_dinner():
    rows, ctx = arrival_day("15:00")
    with pytest.raises(ReplanError) as e:
        plan_meal_insert(rows, RESTAURANT, ctx, 0, "fixture", "itin", "lunch", make_room=True)
    assert "已经过了午饭时间" in e.value.message and "晚饭" in e.value.message


def test_normal_day_with_lunch_is_unchanged():
    """本来就有午饭的一天：只是给那顿饭填上餐厅，不去掉任何站。"""
    rows, ctx = arrival_day("10:00")
    ch = plan_meal_insert(rows, RESTAURANT, ctx, 0, "fixture", "itin", "lunch", make_room=True)
    assert ch.dropped == [] and ch.deletes == []


def test_explicit_lunch_overrides_meals_disabled_in_profile():
    rows, ctx = arrival_day("10:00")
    ctx = replace(ctx, meals=meal_windows(None, ["dinner"]))
    ch = plan_meal_insert(rows, RESTAURANT, ctx, 0, "fixture", "itin", "lunch", make_room=True)
    assert lunch_values(ch)["title"] == "午餐 · 测试餐厅"


# ---- 工作日 / 周末游玩时间（#114）不能盖过这次行程明确说的时间 -------------------------------


def test_arrival_card_still_narrows_day_with_weekday_window():
    rows, ctx = arrival_day("13:00", weekday_window=("08:00", "22:00"))
    assert ctx.window(0)[0] == to_min("14:00")  # 抵达卡（落地 + 1 小时），不是 08:00
    ch, _ = plan_reflow(rows, ctx, 0, "fixture", "itin", 1)
    starts = [to_min(v["start_time"]) for _, v in ch.updates if "start_time" in v]
    assert all(s >= to_min("14:00") for s in starts)


def test_trip_window_from_chat_beats_weekday_window():
    ctx = replace(chengdu_demo_ctx(TUESDAY), weekday_window=("08:00", "22:00"))
    loaded = apply_windows(ctx, {"day_window": {"start": "10:30"}})
    assert loaded.window(0) == (to_min("10:30"), to_min("22:00"))
    assert ctx.window(0)[0] == to_min("08:00")  # 没说过就还是工作日的时间


def test_note_time_overrides_weekday_and_weekend_defaults():
    profile = {
        "weekday_start": "08:00:00",
        "weekday_end": "22:00:00",
        "weekend_start": "09:00:00",
        "weekend_end": "23:00:00",
    }
    out = apply_to_profile(profile, Intent(daily_start="10:00"))
    assert out["weekday_start"] == out["weekend_start"] == "10:00"
    assert out["weekday_end"] == "22:00:00"  # 没说结束时间，不动
    trip = {
        "id": "t",
        "destination_city": "成都",
        "start_date": "2026-10-06",
        "end_date": "2026-10-07",
        "base_lat": 30.657,
        "base_lng": 104.066,
    }
    assert trip_to_ctx(trip, out).window(0)[0] == to_min("10:00")
