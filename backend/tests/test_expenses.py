from collections.abc import Iterator

import httpx
import pytest
from fastapi.testclient import TestClient

from app.api.expenses import split_evenly
from app.auth import current_user
from app.main import app
from app.supabase_client import get_supabase

TEST_USER = "11111111-1111-1111-1111-111111111111"
OTHER_USER = "22222222-2222-2222-2222-222222222222"
THIRD_USER = "33333333-3333-3333-3333-333333333333"


def _response(status_code: int, body=None) -> httpx.Response:
    if body is None:
        return httpx.Response(status_code)
    return httpx.Response(status_code, json=body)


class ScriptedSupabase:
    def __init__(self, responses: list[httpx.Response]):
        self._responses = iter(responses)
        self.calls: list[tuple[str, str]] = []
        self.requests: list[httpx.Request] = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.calls.append((request.method, request.url.path))
        self.requests.append(request)
        try:
            return next(self._responses)
        except StopIteration as exc:
            message = f"unexpected extra request: {request.method} {request.url}"
            raise AssertionError(message) from exc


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
        return TestClient(app, raise_server_exceptions=False), scripted

    yield _make
    app.dependency_overrides.clear()


def _payload(**overrides):
    payload = {
        "trip_id": "trip-1",
        "expense_date": "2026-10-02",
        "category": "food",
        "title": "火锅",
        "amount_cents": 100,
        "currency": "CNY",
        "payer_id": TEST_USER,
        "shares": [{"user_id": TEST_USER}, {"user_id": OTHER_USER}, {"user_id": THIRD_USER}],
    }
    payload.update(overrides)
    return payload


def test_split_evenly_assigns_remainder_by_sorted_user_id():
    assert split_evenly(100, [THIRD_USER, TEST_USER, OTHER_USER]) == [
        {"user_id": TEST_USER, "share_cents": 34},
        {"user_id": OTHER_USER, "share_cents": 33},
        {"user_id": THIRD_USER, "share_cents": 33},
    ]


def test_create_expense_success(client_for):
    members = [{"user_id": user_id} for user_id in (TEST_USER, OTHER_USER, THIRD_USER)]
    expense = {"id": "expense-1", **_payload()}
    expense.pop("shares")
    client, scripted = client_for(
        [
            _response(200, members),
            _response(201, [expense]),
            _response(201, [{"id": "share-1"}]),
            _response(204),
        ]
    )

    resp = client.post("/api/expenses", json=_payload(), headers={"Authorization": "Bearer x"})

    assert resp.status_code == 201
    assert [share["share_cents"] for share in resp.json()["expense"]["shares"]] == [34, 33, 33]
    assert scripted.calls == [
        ("GET", "/rest/v1/trip_members"),
        ("POST", "/rest/v1/expenses"),
        ("POST", "/rest/v1/expense_shares"),
        ("DELETE", "/rest/v1/daily_bill_confirmations"),
    ]


def test_create_expense_rejects_non_member_payer(client_for):
    client, scripted = client_for([_response(200, [{"user_id": TEST_USER}])])
    resp = client.post(
        "/api/expenses",
        json=_payload(payer_id=OTHER_USER, shares=[{"user_id": TEST_USER}]),
        headers={"Authorization": "Bearer x"},
    )
    assert resp.status_code == 422
    assert resp.json()["error"]["code"] == "INVALID_EXPENSE"
    assert scripted.calls == [("GET", "/rest/v1/trip_members")]


def test_create_expense_rejects_non_member_share(client_for):
    client, _ = client_for([_response(200, [{"user_id": TEST_USER}])])
    resp = client.post(
        "/api/expenses",
        json=_payload(shares=[{"user_id": TEST_USER}, {"user_id": OTHER_USER}]),
        headers={"Authorization": "Bearer x"},
    )
    assert resp.status_code == 422
    assert resp.json()["error"]["code"] == "INVALID_EXPENSE"


def test_create_expense_rejects_duplicate_shares_before_database(client_for):
    client, scripted = client_for([])
    resp = client.post(
        "/api/expenses",
        json=_payload(shares=[{"user_id": TEST_USER}, {"user_id": TEST_USER}]),
        headers={"Authorization": "Bearer x"},
    )
    assert resp.status_code == 422
    assert scripted.calls == []


def test_create_expense_compensates_when_share_insert_fails(client_for):
    members = [{"user_id": TEST_USER}]
    expense = {"id": "expense-1", **_payload(shares=[{"user_id": TEST_USER}])}
    expense.pop("shares")
    client, scripted = client_for(
        [
            _response(200, members),
            _response(201, [expense]),
            _response(500, {"message": "boom"}),
            _response(204),
        ]
    )
    resp = client.post(
        "/api/expenses",
        json=_payload(shares=[{"user_id": TEST_USER}]),
        headers={"Authorization": "Bearer x"},
    )
    assert resp.status_code == 500
    assert scripted.calls[-1] == ("DELETE", "/rest/v1/expenses")


def test_create_expenses_batch_uses_transaction_rpc(client_for):
    created = [{"id": "expense-1", "amount_cents": 100, "shares": []}]
    client, scripted = client_for([_response(200, created)])
    payload = {
        "trip_id": "trip-1",
        "expense_date": "2026-10-02",
        "expenses": [
            {
                "category": "food",
                "title": "火锅",
                "amount_cents": 100,
                "currency": "CNY",
                "payer_id": TEST_USER,
                "shares": [{"user_id": TEST_USER}],
            }
        ],
    }
    resp = client.post("/api/expenses/batch", json=payload, headers={"Authorization": "Bearer x"})
    assert resp.status_code == 201
    assert resp.json() == {"expenses": created}
    assert scripted.calls == [("POST", "/rest/v1/rpc/create_expenses_batch")]


def test_create_expenses_batch_returns_failed_index(client_for):
    client, _ = client_for([_response(400, {"message": "INVALID_EXPENSE:1"})])
    item = {
        "category": "food",
        "title": "火锅",
        "amount_cents": 100,
        "currency": "CNY",
        "payer_id": TEST_USER,
        "shares": [{"user_id": TEST_USER}],
    }
    resp = client.post(
        "/api/expenses/batch",
        json={"trip_id": "trip-1", "expense_date": "2026-10-02", "expenses": [item, item]},
        headers={"Authorization": "Bearer x"},
    )
    assert resp.status_code == 422
    assert resp.json()["error"]["failed_index"] == 1


def test_confirm_daily_expenses_returns_progress(client_for):
    members = [{"user_id": TEST_USER}, {"user_id": OTHER_USER}, {"user_id": THIRD_USER}]
    client, scripted = client_for(
        [_response(200, members), _response(201), _response(200, [{"user_id": TEST_USER}])]
    )
    resp = client.post(
        "/api/expenses/daily-confirm",
        json={"trip_id": "trip-1", "bill_date": "2026-10-02"},
        headers={"Authorization": "Bearer x"},
    )
    assert resp.status_code == 200
    assert resp.json() == {"confirmed": 1, "total_members": 3, "settlement": None}
    assert scripted.calls == [
        ("GET", "/rest/v1/trip_members"),
        ("POST", "/rest/v1/daily_bill_confirmations"),
        ("GET", "/rest/v1/daily_bill_confirmations"),
    ]
