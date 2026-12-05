"""天气：Open-Meteo 解析、室内外判断、下雨天排期、带伞提醒、行程天气接口。全部离线（不发真实请求）。"""

import asyncio
from dataclasses import replace
from datetime import date

import httpx

from app import weather as wx
from app.api.weather import day_report
from app.graph.indoor import is_outdoor, outdoor_by_name
from app.graph.models import load_fixture
from app.graph.nodes import schedule_days, wet_outdoor_count
from app.graph.persist import item_notes, plan_to_item_rows
from app.graph.pipeline import chengdu_demo_ctx, plan_itinerary
from app.graph.workflow import Deps, _fetch_weather
from app.weather import DayWeather, parse_daily

TUESDAY = date(2026, 10, 6)
RAIN = lambda d: DayWeather(d, 63, 90, 18.0, 12.0)
SUN = lambda d: DayWeather(d, 0, 5, 24.0, 15.0)

PAYLOAD = {
    "daily": {
        "time": ["2026-10-06", "2026-10-07", "2026-10-08", "2026-10-09"],
        "weather_code": [0, 63, 80, 3],
        "precipitation_probability_max": [3, 85, 30, None],
        "temperature_2m_max": [25.1, 19.0, 21.0, 22.0],
        "temperature_2m_min": [15.0, 13.0, 14.0, 14.0],
    }
}


def test_parse_daily_and_rainy_threshold():
    days = parse_daily(PAYLOAD)
    assert [days[d].rainy for d in sorted(days)] == [
        False,
        True,
        False,
        False,
    ]  # 阵雨但只有 30%：不算
    assert days[date(2026, 10, 7)].text_zh == "雨"
    assert days[date(2026, 10, 9)].precip_prob is None
    assert days[date(2026, 10, 7)].to_dict()["date"] == "2026-10-07"
    assert parse_daily({}) == {}


def test_fetch_forecast_mock_transport_and_failure(monkeypatch):
    wx._cache.clear()
    ok = httpx.AsyncClient(
        transport=httpx.MockTransport(lambda r: httpx.Response(200, json=PAYLOAD))
    )
    got = asyncio.run(wx.fetch_forecast(30.6, 104.0, ok))
    assert len(got) == 4
    wx._cache.clear()
    bad = httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(429)))
    assert asyncio.run(wx.fetch_forecast(30.6, 104.0, bad)) == {}
    assert asyncio.run(wx.fetch_forecast(0.0, 0.0)) == {}  # 没坐标不查


def test_trip_weather_only_returns_days_with_forecast(monkeypatch):
    async def fake(lat, lng):
        return parse_daily(PAYLOAD)

    monkeypatch.setattr(wx, "fetch_forecast", fake)
    got = asyncio.run(wx.trip_weather(date(2026, 10, 8), 5, 30.6, 104.0))
    assert sorted(got) == [0, 1]  # 10/8、10/9 有预报，10/10 之后超出范围


def test_outdoor_classification():
    assert outdoor_by_name("人民公园")
    assert outdoor_by_name("北京动物园")
    assert outdoor_by_name("景山公园")
    assert not outdoor_by_name("中国国家博物馆")
    assert not outdoor_by_name("海洋馆")
    assert not outdoor_by_name("成都远洋太古里", category="shopping")
    assert not outdoor_by_name("文殊院")  # 不确定的不当户外
    assert outdoor_by_name("某处", tags={"nature"})
    pois, _ = load_fixture("chengdu")
    by_name = {p.name: is_outdoor(p) for p in pois}
    assert by_name["人民公园"] and by_name["宽窄巷子"] and not by_name["四川博物院"]


def _plan(weather=None):
    pois, _ = load_fixture("chengdu")
    ctx = replace(chengdu_demo_ctx(TUESDAY), weather=weather or {})
    return plan_itinerary(ctx, pois)


def _rain_on(day: int) -> dict:
    return {i: (RAIN if i == day else SUN)(date(2026, 10, 6 + i)) for i in range(3)}


def test_rainy_day_gets_fewer_outdoor_stops():
    # 一簇全是户外（两个公园），一簇全是室内（两个博物馆），两天：哪天下雨，那天就排博物馆
    pois = {p.name: p for p in load_fixture("chengdu")[0]}
    parks = [pois["人民公园"], pois["望江楼公园"]]
    museums = [pois["成都博物馆"], pois["四川博物院"]]
    for rainy in (0, 1):
        weather = {i: (RAIN if i == rainy else SUN)(date(2026, 10, 6 + i)) for i in range(2)}
        ctx = replace(chengdu_demo_ctx(TUESDAY), days=2, weather=weather)
        days = schedule_days([parks, museums], [], ctx)
        assert {it.poi.name for it in days[rainy].items} <= {p.name for p in museums}
        assert wet_outdoor_count(days, ctx) == 0


def test_weather_never_drops_stops():
    base = _plan()
    for day in range(3):
        weather = {i: (RAIN if i == day else SUN)(date(2026, 10, 6 + i)) for i in range(3)}
        aware = _plan(weather)
        assert sum(len(d.items) for d in aware.days) == sum(len(d.items) for d in base.days)
        assert wet_outdoor_count(aware.days, aware.ctx) <= wet_outdoor_count(base.days, aware.ctx)


def test_no_weather_means_same_plan_as_before():
    a, b = _plan(), _plan({})
    assert [[it.poi.poi_id for it in d.items] for d in a.days] == [
        [it.poi.poi_id for it in d.items] for d in b.days
    ]


def test_rain_note_only_on_outdoor_items():
    weather = {i: RAIN(date(2026, 10, 6 + i)) for i in range(3)}
    plan = _plan(weather)
    rows = plan_to_item_rows(plan, "itin")
    pois = [r for r in rows if r["kind"] == "poi"]
    for r in pois:
        has_note = "记得带伞" in (r.get("notes") or "")
        assert has_note == outdoor_by_name(r["title"]), r["title"]
    it = next(it for d in plan.days for it in d.items)
    assert "带伞" not in item_notes(it, SUN(TUESDAY))
    assert "带伞" not in item_notes(it, None)


def test_day_report_tips_and_swap():
    rows = [
        {"kind": "poi", "day_index": 1, "title": "景山公园"},
        {"kind": "poi", "day_index": 1, "title": "北海公园"},
        {"kind": "meal", "day_index": 1, "title": "午餐 · 某某公园餐厅"},
        {"kind": "poi", "day_index": 2, "title": "中国国家博物馆"},
        {"kind": "poi", "day_index": 3, "title": "颐和园"},
    ]
    forecast = {0: RAIN(TUESDAY), 1: SUN(date(2026, 10, 7))}  # 第 3 天超出预报范围
    rep = day_report(rows, TUESDAY, 3, forecast)
    assert rep[0]["outdoor_stops"] == ["景山公园", "北海公园"]  # 用餐行不算
    assert (
        rep[0]["swap_with"] == 2 and "Day 2 对调" in rep[0]["tip_zh"] and "带伞" in rep[0]["tip_zh"]
    )
    assert rep[0]["tip_en"].startswith("Day 1: rain expected (90% chance)")
    assert rep[1]["tip_zh"] is None and rep[2]["weather"] is None
    # 下雨但都是室内：只提醒带伞，不建议对调
    rep2 = day_report(rows, TUESDAY, 3, {1: RAIN(date(2026, 10, 7))})
    assert rep2[1]["swap_with"] is None and "室内" in rep2[1]["tip_zh"]


def test_fetch_weather_node_never_breaks_generation():
    ctx = chengdu_demo_ctx(TUESDAY)

    async def boom(*a):
        raise RuntimeError("down")

    async def ok(start, days, lat, lng):
        return {0: RAIN(start)}

    asyncio.run(_fetch_weather({"ctx": ctx}, Deps(weather=boom)))
    assert ctx.weather == {}
    asyncio.run(_fetch_weather({"ctx": ctx}, Deps(weather=ok)))
    assert ctx.weather[0].rainy
    ctx2 = chengdu_demo_ctx(TUESDAY)
    asyncio.run(_fetch_weather({"ctx": ctx2}, Deps()))
    assert ctx2.weather == {}


def test_weather_endpoint(monkeypatch):
    from fastapi.testclient import TestClient

    from app.api import itinerary as api
    from app.api import weather as weather_api
    from app.main import app

    async def fake(lat, lng):
        return parse_daily(PAYLOAD)

    monkeypatch.setattr(weather_api, "fetch_forecast", fake)
    app.dependency_overrides[api.current_user] = lambda: "u1"
    try:
        client = TestClient(app)
        r = client.get("/api/weather", params={"lat": 39.9, "lng": 116.4})
        assert r.status_code == 200
        body = r.json()
        assert body["horizon_days"] == 16 and len(body["days"]) == 4
        assert body["days"][1]["rainy"] and body["days"][1]["text_en"] == "Rain"
        assert client.get("/api/weather", params={"lat": 200, "lng": 0}).status_code == 422
        assert client.get("/api/itinerary/not-a-uuid/weather").status_code == 422
    finally:
        app.dependency_overrides.clear()
