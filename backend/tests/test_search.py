from collections.abc import Iterator

import httpx
import pytest
from fastapi.testclient import TestClient

from app.auth import current_user
from app.main import app
from app.supabase_client import get_supabase

TEST_USER = "11111111-1111-1111-1111-111111111111"


class ScriptedSupabase:
    def __init__(self, responses: list[httpx.Response]):
        self._responses = iter(responses)
        self.calls: list[tuple[str, str]] = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.calls.append((request.method, request.url.path))
        try:
            return next(self._responses)
        except StopIteration as exc:
            message = f"unexpected extra request: {request.method} {request.url}"
            raise AssertionError(message) from exc


@pytest.fixture
def client_for() -> Iterator:
    def _make(responses: list[httpx.Response] | None = None, user_id: str = TEST_USER):
        scripted = ScriptedSupabase(responses or [])
        mock_client = httpx.AsyncClient(
            transport=httpx.MockTransport(scripted.handler), base_url="http://testserver/rest/v1"
        )

        async def override_supabase():
            yield mock_client

        app.dependency_overrides[current_user] = lambda: user_id
        app.dependency_overrides[get_supabase] = override_supabase
        return TestClient(app, raise_server_exceptions=False), scripted

    yield _make
    app.dependency_overrides.clear()


def test_search_airports_by_city_name_returns_candidates(client_for):
    client, _ = client_for([])

    resp = client.get("/api/search/airports", params={"q": "纽约"})

    assert resp.status_code == 200
    codes = {a["code"] for a in resp.json()["airports"]}
    assert codes == {"JFK", "EWR", "LGA"}  # 一个城市多个机场，全部给出来让用户挑


def test_search_airports_requires_non_empty_query(client_for):
    client, _ = client_for([])

    resp = client.get("/api/search/airports", params={"q": ""})

    assert resp.status_code == 422


def test_domestic_flight_search_has_no_price_and_skips_recording(client_for):
    client, scripted = client_for([])  # 没准备 price_quotes 的响应：不该有写请求

    resp = client.get(
        "/api/search/flights", params={"from": "CTU", "to": "PEK", "date": "2026-10-01", "pax": 2}
    )

    assert resp.status_code == 200
    options = resp.json()["options"]
    assert len(options) == 1
    assert options[0]["price_cents"] is None
    assert options[0]["provider"] == "ctrip"
    assert scripted.calls == []  # 没有真实价格，不写 price_quotes


def test_overseas_flight_search_sorted_by_price_and_recorded(client_for):
    client, scripted = client_for([httpx.Response(201, json=[])])

    resp = client.get(
        "/api/search/flights", params={"from": "PVG", "to": "NRT", "date": "2026-10-01", "pax": 1}
    )

    assert resp.status_code == 200
    options = resp.json()["options"]
    assert len(options) == 2
    assert options[0]["price_cents"] <= options[1]["price_cents"]  # 按价格升序
    assert options[0]["carrier"]  # 有真实航班信息
    assert scripted.calls == [("POST", "/rest/v1/price_quotes")]


def test_flight_search_requires_positive_pax(client_for):
    client, _ = client_for([])

    resp = client.get(
        "/api/search/flights", params={"from": "CTU", "to": "PEK", "date": "2026-10-01", "pax": 0}
    )

    assert resp.status_code == 422


def test_domestic_hotel_search_has_no_price(client_for):
    client, scripted = client_for([])

    resp = client.get(
        "/api/search/hotels",
        params={"city": "成都", "checkin": "2026-10-01", "checkout": "2026-10-04", "pax": 2},
    )

    assert resp.status_code == 200
    options = resp.json()["options"]
    assert options[0]["price_cents"] is None
    assert scripted.calls == []


def test_overseas_hotel_search_returns_geo_fields_and_records(client_for):
    client, scripted = client_for([httpx.Response(201, json=[])])

    resp = client.get(
        "/api/search/hotels",
        params={"city": "Tokyo", "checkin": "2026-10-01", "checkout": "2026-10-04", "pax": 2},
    )

    assert resp.status_code == 200
    options = resp.json()["options"]
    assert options[0]["lat"] is not None
    assert options[0]["distance_to_center_m"] is not None
    assert scripted.calls == [("POST", "/rest/v1/price_quotes")]


def test_recording_failure_does_not_break_search_response(client_for):
    client, scripted = client_for([httpx.Response(500, json={"error": "db down"})])

    resp = client.get(
        "/api/search/flights", params={"from": "PVG", "to": "NRT", "date": "2026-10-01", "pax": 1}
    )

    assert resp.status_code == 200  # 写 price_quotes 失败不该拖垮搜索结果
    assert len(resp.json()["options"]) == 2
    assert scripted.calls == [("POST", "/rest/v1/price_quotes")]
