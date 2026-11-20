from collections.abc import Iterator

import httpx
import pytest
from fastapi.testclient import TestClient

from app.api.trips import _generate_invite_code
from app.auth import current_user
from app.main import app
from app.supabase_client import get_supabase

TEST_USER = "11111111-1111-1111-1111-111111111111"
OTHER_USER = "22222222-2222-2222-2222-222222222222"


def _response(status_code: int, body) -> httpx.Response:
    return httpx.Response(status_code, json=body)


class ScriptedSupabase:
    """按顺序回放响应，并记录每次调用的 method+path，方便测试断言调用顺序。"""

    def __init__(self, responses: list[httpx.Response]):
        self._responses = iter(responses)
        self.calls: list[tuple[str, str]] = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.calls.append((request.method, request.url.path))
        try:
            return next(self._responses)
        except StopIteration as exc:
            raise AssertionError(f"unexpected extra request: {request.method} {request.url}") from exc


@pytest.fixture
def client_for() -> Iterator:
    def _make(responses: list[httpx.Response], user_id: str = TEST_USER):
        scripted = ScriptedSupabase(responses)
        mock_client = httpx.AsyncClient(
            transport=httpx.MockTransport(scripted.handler), base_url="http://testserver/rest/v1"
        )

        async def override_supabase():
            yield mock_client

        app.dependency_overrides[current_user] = lambda: user_id
        app.dependency_overrides[get_supabase] = override_supabase
        # raise_server_exceptions=False：我们要断言未处理异常时的 500 JSON 响应体，
        # 而不是让 TestClient 把异常重新抛出来（这是它默认给调试用的行为）。
        return TestClient(app, raise_server_exceptions=False), scripted

    yield _make
    app.dependency_overrides.clear()


def _trip_payload():
    return {
        "title": "成都 4 天",
        "market": "domestic",
        "destination_city": "成都",
        "destination_country": "CN",
        "start_date": "2026-10-01",
        "end_date": "2026-10-04",
        "party_size": 3,
        "currency": "CNY",
    }


def test_invite_code_is_six_unambiguous_uppercase_characters():
    ambiguous = set("0O1I")

    for _ in range(500):
        code = _generate_invite_code()
        assert len(code) == 6
        assert code.isalnum()
        assert code == code.upper()
        assert not ambiguous.intersection(code)


def test_create_trip_success(client_for):
    client, scripted = client_for(
        [
            _response(201, [{"id": "trip-1", "invite_code": "ABCDEF", "status": "draft"}]),
            _response(201, [{"id": "tm-1"}]),
        ]
    )
    resp = client.post("/api/trips", json=_trip_payload(), headers={"Authorization": "Bearer x"})
    assert resp.status_code == 201
    assert resp.json() == {"trip": {"id": "trip-1", "invite_code": "ABCDEF", "status": "draft"}}
    assert scripted.calls == [("POST", "/rest/v1/trips"), ("POST", "/rest/v1/trip_members")]


def test_create_trip_retries_on_invite_code_conflict(client_for):
    client, scripted = client_for(
        [
            _response(409, {"code": "23505", "message": "duplicate key"}),
            _response(201, [{"id": "trip-2", "invite_code": "XXXXXX", "status": "draft"}]),
            _response(201, [{"id": "tm-2"}]),
        ]
    )
    resp = client.post("/api/trips", json=_trip_payload(), headers={"Authorization": "Bearer x"})
    assert resp.status_code == 201
    assert resp.json()["trip"]["id"] == "trip-2"
    assert len(scripted.calls) == 3


def test_create_trip_member_insert_failure_compensates(client_for):
    client, scripted = client_for(
        [
            _response(201, [{"id": "trip-3", "invite_code": "YYYYYY", "status": "draft"}]),
            _response(500, {"message": "boom"}),
            _response(200, {}),  # DELETE /trips 补偿
        ]
    )
    resp = client.post("/api/trips", json=_trip_payload(), headers={"Authorization": "Bearer x"})
    assert resp.status_code == 500
    assert resp.json()["error"]["code"] == "INTERNAL_ERROR"
    assert scripted.calls == [
        ("POST", "/rest/v1/trips"),
        ("POST", "/rest/v1/trip_members"),
        ("DELETE", "/rest/v1/trips"),
    ]


def test_join_trip_invalid_code(client_for):
    client, _ = client_for([_response(200, [])])
    resp = client.post(
        "/api/trips/trip-1/members/join",
        json={"invite_code": "NOPE01"},
        headers={"Authorization": "Bearer x"},
    )
    assert resp.status_code == 404
    assert resp.json()["error"]["code"] == "INVALID_CODE"


def test_join_trip_already_member(client_for):
    client, _ = client_for(
        [
            _response(200, [{"id": "trip-1", "party_size": 3}]),
            _response(200, [{"user_id": TEST_USER}]),
        ]
    )
    resp = client.post(
        "/api/trips/trip-1/members/join",
        json={"invite_code": "AAAA01"},
        headers={"Authorization": "Bearer x"},
    )
    assert resp.status_code == 409
    assert resp.json()["error"]["code"] == "ALREADY_MEMBER"


def test_join_trip_full(client_for):
    client, _ = client_for(
        [
            _response(200, [{"id": "trip-1", "party_size": 1}]),
            _response(200, [{"user_id": OTHER_USER}]),
        ]
    )
    resp = client.post(
        "/api/trips/trip-1/members/join",
        json={"invite_code": "AAAA01"},
        headers={"Authorization": "Bearer x"},
    )
    assert resp.status_code == 409
    assert resp.json()["error"]["code"] == "TRIP_FULL"


def test_join_trip_success(client_for):
    client, scripted = client_for(
        [
            _response(200, [{"id": "trip-1", "party_size": 3}]),
            _response(200, []),
            _response(201, [{"id": "tm-3"}]),
        ]
    )
    resp = client.post(
        "/api/trips/trip-1/members/join",
        json={"invite_code": "aaaa01"},
        headers={"Authorization": "Bearer x"},
    )
    assert resp.status_code == 200
    assert resp.json() == {"trip_id": "trip-1"}
    assert scripted.calls[-1] == ("POST", "/rest/v1/trip_members")


def test_join_trip_by_code_without_known_trip_id(client_for):
    client, scripted = client_for(
        [
            _response(200, [{"id": "trip-1", "party_size": 3}]),
            _response(200, []),
            _response(201, [{"id": "tm-3"}]),
        ]
    )
    resp = client.post(
        "/api/trips/members/join",
        json={"invite_code": "aaaa22"},
        headers={"Authorization": "Bearer x"},
    )
    assert resp.status_code == 200
    assert resp.json() == {"trip_id": "trip-1"}
    assert scripted.calls == [
        ("GET", "/rest/v1/trips"),
        ("GET", "/rest/v1/trip_members"),
        ("POST", "/rest/v1/trip_members"),
    ]


def test_join_trip_rejects_code_for_different_path_trip(client_for):
    client, scripted = client_for([_response(200, [{"id": "trip-2", "party_size": 3}])])
    resp = client.post(
        "/api/trips/trip-1/members/join",
        json={"invite_code": "AAAA22"},
        headers={"Authorization": "Bearer x"},
    )
    assert resp.status_code == 404
    assert resp.json()["error"]["code"] == "INVALID_CODE"
    assert scripted.calls == [("GET", "/rest/v1/trips")]


def test_list_trip_members(client_for):
    members = [
        {
            "user_id": TEST_USER,
            "role": "owner",
            "joined_at": "2026-09-27T12:00:00Z",
            "profile": {"display_name": "Dazy", "avatar_url": None, "payment_note": None},
        }
    ]
    client, scripted = client_for([_response(200, [{"user_id": TEST_USER}]), _response(200, members)])
    resp = client.get("/api/trips/trip-1/members", headers={"Authorization": "Bearer x"})
    assert resp.status_code == 200
    assert resp.json() == {"members": members}
    assert scripted.calls == [("GET", "/rest/v1/trip_members"), ("GET", "/rest/v1/trip_members")]


def test_leave_trip_rejects_owner(client_for):
    client, scripted = client_for([_response(200, [{"role": "owner"}])])
    resp = client.delete("/api/trips/trip-1/members/me", headers={"Authorization": "Bearer x"})
    assert resp.status_code == 409
    assert resp.json()["error"]["code"] == "OWNER_CANNOT_LEAVE"
    assert scripted.calls == [("GET", "/rest/v1/trip_members")]


def test_leave_trip_rejects_unsettled_expenses(client_for):
    client, scripted = client_for(
        [
            _response(200, [{"role": "member"}]),
            _response(200, [{"id": "expense-1"}]),
            _response(200, []),
        ]
    )
    resp = client.delete("/api/trips/trip-1/members/me", headers={"Authorization": "Bearer x"})
    assert resp.status_code == 409
    assert resp.json()["error"]["code"] == "UNSETTLED_EXPENSES"
    assert scripted.calls == [
        ("GET", "/rest/v1/trip_members"),
        ("GET", "/rest/v1/expenses"),
        ("GET", "/rest/v1/settlements"),
    ]


def test_leave_trip_without_expenses(client_for):
    client, scripted = client_for(
        [_response(200, [{"role": "member"}]), _response(200, []), _response(204, None)]
    )
    resp = client.delete("/api/trips/trip-1/members/me", headers={"Authorization": "Bearer x"})
    assert resp.status_code == 204
    assert scripted.calls == [
        ("GET", "/rest/v1/trip_members"),
        ("GET", "/rest/v1/expenses"),
        ("DELETE", "/rest/v1/trip_members"),
    ]




def test_delete_trip_by_owner(client_for):
    client, scripted = client_for([_response(200, [{"owner_id": TEST_USER}]), _response(204, None)])
    resp = client.delete("/api/trips/trip-1", headers={"Authorization": "Bearer x"})
    assert resp.status_code == 204
    assert scripted.calls == [("GET", "/rest/v1/trips"), ("DELETE", "/rest/v1/trips")]


def test_delete_trip_rejects_non_owner(client_for):
    client, scripted = client_for([_response(200, [{"owner_id": OTHER_USER}])])
    resp = client.delete("/api/trips/trip-1", headers={"Authorization": "Bearer x"})
    assert resp.status_code == 403
    assert resp.json()["error"]["code"] == "NOT_TRIP_OWNER"
    assert scripted.calls == [("GET", "/rest/v1/trips")]


def test_delete_trip_not_found(client_for):
    client, scripted = client_for([_response(200, [])])
    resp = client.delete("/api/trips/trip-1", headers={"Authorization": "Bearer x"})
    assert resp.status_code == 404
    assert resp.json()["error"]["code"] == "NOT_FOUND"
    assert scripted.calls == [("GET", "/rest/v1/trips")]


def test_update_base_not_member(client_for):
    client, _ = client_for([_response(200, [])])
    resp = client.patch(
        "/api/trips/trip-1/base",
        json={"base_hotel_name": "成都太古里亚朵"},
        headers={"Authorization": "Bearer x"},
    )
    assert resp.status_code == 403
    assert resp.json()["error"]["code"] == "NOT_TRIP_MEMBER"


def test_update_base_success(client_for):
    client, scripted = client_for(
        [
            _response(200, [{"user_id": TEST_USER}]),
            _response(
                200,
                [{"id": "trip-1", "base_hotel_name": "成都太古里亚朵", "base_lat": 30.65, "base_lng": 104.08}],
            ),
        ]
    )
    resp = client.patch(
        "/api/trips/trip-1/base",
        json={"base_hotel_name": "成都太古里亚朵", "base_lat": 30.65, "base_lng": 104.08},
        headers={"Authorization": "Bearer x"},
    )
    assert resp.status_code == 200
    assert resp.json()["trip"]["base_hotel_name"] == "成都太古里亚朵"
    assert scripted.calls == [("GET", "/rest/v1/trip_members"), ("PATCH", "/rest/v1/trips")]


def test_update_transport_success(client_for):
    saved = {
        "id": "trip-1",
        "transport_mode": "train",
        "departure_place": "北京南站",
        "arrival_place": "上海虹桥站",
        "intercity_transport_cents": 221_200,
        "intercity_transport_source": "manual",
    }
    client, scripted = client_for(
        [_response(200, [{"user_id": TEST_USER}]), _response(200, [saved])]
    )

    resp = client.patch(
        "/api/trips/trip-1/transport",
        json={
            "transport_mode": "train",
            "departure_place": "北京南站",
            "arrival_place": "上海虹桥站",
            "intercity_transport_cents": 221_200,
            "intercity_transport_source": "manual",
        },
        headers={"Authorization": "Bearer x"},
    )

    assert resp.status_code == 200
    assert resp.json()["trip"]["intercity_transport_cents"] == 221_200
    assert scripted.calls == [("GET", "/rest/v1/trip_members"), ("PATCH", "/rest/v1/trips")]


def test_update_transport_rejects_negative_total(client_for):
    client, scripted = client_for([])

    resp = client.patch(
        "/api/trips/trip-1/transport",
        json={
            "transport_mode": "train",
            "departure_place": "北京南站",
            "arrival_place": "上海虹桥站",
            "intercity_transport_cents": -1,
            "intercity_transport_source": "manual",
        },
        headers={"Authorization": "Bearer x"},
    )

    assert resp.status_code == 422
    assert scripted.calls == []


def test_update_lodging_budget_success(client_for):
    saved = {
        "id": "trip-1",
        "lodging_budget_cents": 320_000,
        "lodging_budget_source": "manual",
    }
    client, scripted = client_for(
        [_response(200, [{"user_id": TEST_USER}]), _response(200, [saved])]
    )

    resp = client.patch(
        "/api/trips/trip-1/lodging-budget",
        json={"lodging_budget_cents": 320_000, "lodging_budget_source": "manual"},
        headers={"Authorization": "Bearer x"},
    )

    assert resp.status_code == 200
    assert resp.json()["trip"]["lodging_budget_cents"] == 320_000
    assert scripted.calls == [("GET", "/rest/v1/trip_members"), ("PATCH", "/rest/v1/trips")]
