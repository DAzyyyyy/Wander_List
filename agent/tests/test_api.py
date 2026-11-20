"""接口测试：用内存里的假 repo 替换 Supabase，覆盖 202 → 后台生成 → 轮询 的完整流程。"""

import asyncio
import copy

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import itinerary as api
from app.errors import install_error_handlers
from providers import ProviderError
from providers.models import POI as ProviderPOI

TRIP_ID = "0789ee4f-058b-41c8-8b91-167f0e083cb6"
OWNER = "6c5ae630-f3b1-462c-9f94-77851288a1cc"
STRANGER = "84148146-5bc9-456a-801a-f20326b32944"


class FakeRepo:
    def __init__(self, db):
        self.db = db

    async def aclose(self):
        pass

    async def is_member(self, trip_id, user_id):
        return (trip_id, user_id) in self.db["members"]

    async def get_trip(self, trip_id):
        return self.db["trips"].get(trip_id)

    async def get_profile(self, user_id):
        return {
            "pace": "balanced",
            "interests": [],
            "daily_start": "09:00:00",
            "daily_end": "21:00:00",
        }

    async def get_active_itinerary(self, trip_id):
        return next(
            (i for i in self.db["itineraries"] if i["trip_id"] == trip_id and i["is_active"]),
            None,
        )

    async def get_run(self, run_id):
        return self.db["runs"].get(run_id)

    async def itinerary_for_run(self, run_id):
        return next(
            (i["id"] for i in self.db["itineraries"] if i["agent_run_id"] == run_id),
            None,
        )

    async def create_run(self, trip_id, kind="generate"):
        run_id = f"00000000-0000-0000-0000-{len(self.db['runs']) + 1:012d}"
        self.db["runs"][run_id] = {
            "id": run_id,
            "trip_id": trip_id,
            "success": False,
            "error_code": "running",
            "created_at": "2099-01-01T00:00:00+00:00",
        }
        return run_id

    async def update_run(self, run_id, values):
        self.db["runs"][run_id].update(values)

    @property
    def rest(self):
        return None

    async def cache_pois(self, rows):
        have = {(r["provider"], r["poi_id"]) for r in self.db["poi_cache"]}
        self.db["poi_cache"].extend(r for r in rows if (r["provider"], r["poi_id"]) not in have)

    async def get_cached_payloads(self, provider, poi_ids):
        return {
            r["poi_id"]: r["payload"]
            for r in self.db["poi_cache"]
            if r["provider"] == provider and r["poi_id"] in poi_ids
        }

    async def update_cached_payload(self, provider, poi_id, payload):
        row = next(
            r for r in self.db["poi_cache"] if r["provider"] == provider and r["poi_id"] == poi_id
        )
        row["payload"] = payload

    async def save_itinerary(self, trip_id, run_id, generated_by, item_rows_for, estimate=None):
        for i in self.db["itineraries"]:
            if i["trip_id"] == trip_id:
                i["is_active"] = False
        itin_id = f"itin-{len(self.db['itineraries']) + 1}"
        self.db["itineraries"].append(
            {
                "id": itin_id,
                "trip_id": trip_id,
                "is_active": True,
                "agent_run_id": run_id,
                **(estimate or {}),
            }
        )
        self.db["items"].extend(item_rows_for(itin_id))
        return itin_id


BASE_DB = {
    "trips": {
        TRIP_ID: {
            "id": TRIP_ID,
            "owner_id": OWNER,
            "destination_city": "成都",
            "start_date": "2026-10-05",
            "end_date": "2026-10-07",
            "base_lat": None,
            "base_lng": None,
            "dest_lat": None,
            "dest_lng": None,
        }
    },
    "members": {(TRIP_ID, OWNER)},
    "runs": {},
    "itineraries": [],
    "items": [],
    "poi_cache": [],
}


def no_provider(trip, repo):
    """默认没有真实 Provider（也防止开发机上 export 了 key 时测试去打真实接口）。"""
    raise ProviderError("PROVIDER_UNAVAILABLE", "测试里不接真实 Provider", status_code=503)


class FakeTokyoProvider:
    """东京 12 个景点，排成一圈，全天开放。"""

    def __init__(self):
        self.calls = []

    async def search(self, city, category, keyword, limit):
        self.calls.append((city, category, keyword))
        if keyword:
            return []
        return [
            ProviderPOI(
                provider="google",
                poi_id=f"tokyo-{i}",
                name=f"东京景点{i}",
                category="attraction",
                lat=35.68 + 0.01 * (i % 4),
                lng=139.76 + 0.01 * (i // 4),
                rating=4.0 + i / 100,
                raw={"photos": [{"name": f"places/tokyo-{i}/photos/x"}]},
            )
            for i in range(12)
        ][:limit]


@pytest.fixture
def env():
    db = copy.deepcopy(BASE_DB)
    who = {"user": OWNER}
    app = FastAPI()
    install_error_handlers(app)
    app.include_router(api.router, prefix="/api")
    app.dependency_overrides[api.current_user] = lambda: who["user"]
    app.dependency_overrides[api.get_repo_factory] = lambda: lambda: FakeRepo(db)
    app.dependency_overrides[api.get_llm] = lambda: None  # 不打真实 LLM，走模板
    provider = {"factory": no_provider}
    app.dependency_overrides[api.get_poi_provider_factory] = lambda: provider["factory"]
    client = TestClient(app)
    client.provider = provider
    return client, db, who


def test_generate_then_poll_succeeds(env):
    client, db, _ = env
    r = client.post("/api/itinerary/generate", json={"trip_id": TRIP_ID})
    assert r.status_code == 202
    body = r.json()
    assert body["status"] == "running"

    # TestClient 在返回前会跑完 BackgroundTasks
    r = client.get(f"/api/agent/runs/{body['run_id']}")
    assert r.status_code == 200
    run = r.json()
    assert run["status"] == "succeeded", db["runs"]
    assert run["itinerary_id"] == "itin-1"

    pois = [i for i in db["items"] if i["kind"] == "poi"]
    assert len(pois) >= 9  # 每天至少 3 个，下午空着会再补（11-16）
    stored = db["runs"][body["run_id"]]
    assert stored["model"] == "template"
    assert stored["prompt_version"] == "format_reason@v2"


def test_second_generate_needs_regenerate_flag(env):
    client, db, _ = env
    client.post("/api/itinerary/generate", json={"trip_id": TRIP_ID})
    r = client.post("/api/itinerary/generate", json={"trip_id": TRIP_ID})
    assert r.status_code == 409
    r = client.post("/api/itinerary/generate", json={"trip_id": TRIP_ID, "regenerate": True})
    assert r.status_code == 202
    active = [i for i in db["itineraries"] if i["is_active"]]
    assert len(active) == 1 and active[0]["id"] == "itin-2"


def test_non_member_gets_404(env):
    client, _, who = env
    who["user"] = STRANGER
    r = client.post("/api/itinerary/generate", json={"trip_id": TRIP_ID})
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "TRIP_NOT_FOUND"  # 和 backend 同一种错误格式


def test_city_without_provider_or_fixture_marks_run_failed(env):
    client, db, _ = env
    db["trips"][TRIP_ID]["destination_city"] = "东京"
    r = client.post("/api/itinerary/generate", json={"trip_id": TRIP_ID})
    run = client.get(f"/api/agent/runs/{r.json()['run_id']}").json()
    assert run["status"] == "failed"
    assert run["error_code"] == "PROVIDER_UNAVAILABLE"  # iOS 靠这个字段区分失败原因
    assert db["runs"][r.json()["run_id"]]["error_code"] == "PROVIDER_UNAVAILABLE"


def test_chengdu_falls_back_to_fixture_when_provider_down(env):
    client, db, _ = env
    r = client.post("/api/itinerary/generate", json={"trip_id": TRIP_ID})
    run = client.get(f"/api/agent/runs/{r.json()['run_id']}").json()
    assert run["status"] == "succeeded"
    stored = db["runs"][r.json()["run_id"]]
    assert stored["node_timings"]["candidates"]["source"] == "fixture"
    assert db["poi_cache"] == []  # fixture 的 poi_id 是假的，不能写进缓存


def test_real_provider_city_generates_and_caches_selected_pois(env):
    client, db, _ = env
    fake = FakeTokyoProvider()
    client.provider["factory"] = lambda trip, repo: fake
    db["trips"][TRIP_ID].update(
        {"destination_city": "东京", "market": "overseas", "destination_country": "JP"}
    )
    r = client.post("/api/itinerary/generate", json={"trip_id": TRIP_ID})
    run = client.get(f"/api/agent/runs/{r.json()['run_id']}").json()
    assert run["status"] == "succeeded", db["runs"]

    pois = [i for i in db["items"] if i["kind"] == "poi"]
    assert len(pois) >= 9
    assert all(i["poi_id"].startswith("tokyo-") for i in pois)
    assert {i["day_index"] for i in db["items"]} == {1, 2, 3}

    # 选中的 9 个都进了 poi_cache，category 留空，不污染 B 的分类缓存
    cached = {row["poi_id"]: row for row in db["poi_cache"]}
    assert set(cached) == {i["poi_id"] for i in pois}
    assert all(row["category"] is None and row["provider"] == "google" for row in cached.values())
    assert all("tags" not in row["payload"] for row in cached.values())
    assert all(row["payload"]["raw"]["photos"] for row in cached.values())  # 封面图代理从 raw 取图


def test_succeeded_run_has_no_error_code(env):
    client, _, _ = env
    r = client.post("/api/itinerary/generate", json={"trip_id": TRIP_ID})
    run = client.get(f"/api/agent/runs/{r.json()['run_id']}").json()
    assert run["status"] == "succeeded"
    assert run["error_code"] is None


def test_running_status_does_not_leak_sentinel_as_error_code(env):
    client, db, _ = env
    run_id = "00000000-0000-0000-0000-000000000099"
    db["runs"][run_id] = {
        "id": run_id,
        "trip_id": TRIP_ID,
        "success": False,
        "error_code": "running",  # RUNNING_MARKER 哨兵值，还没真正失败
        "created_at": "2099-01-01T00:00:00+00:00",  # 远未来，不会被判定超时
    }
    run = client.get(f"/api/agent/runs/{run_id}").json()
    assert run["status"] == "running"
    assert run["error_code"] is None  # 不能把内部哨兵值 "running" 当错误码透出去


def test_stale_run_reports_timeout_error_code(env):
    client, db, _ = env
    run_id = "00000000-0000-0000-0000-000000000098"
    db["runs"][run_id] = {
        "id": run_id,
        "trip_id": TRIP_ID,
        "success": False,
        "error_code": "running",  # 容器卡死/被杀，从没走到 _mark_failed
        "created_at": "2020-01-01T00:00:00+00:00",  # 远超 STALE_RUN_AFTER
    }
    run = client.get(f"/api/agent/runs/{run_id}").json()
    assert run["status"] == "failed"
    assert run["error_code"] == "TIMEOUT"


def test_bad_uuid_rejected(env):
    client, _, _ = env
    r = client.post("/api/itinerary/generate", json={"trip_id": "not-a-uuid"})
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "VALIDATION_ERROR"


def test_body_validation_uses_error_envelope(env):
    client, _, _ = env
    r = client.post("/api/itinerary/generate", json={})
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "VALIDATION_ERROR"
    assert "trip_id" in r.json()["error"]["message"]


def test_auth_header_required_and_verified(monkeypatch):
    app = FastAPI()
    install_error_handlers(app)
    app.include_router(api.router, prefix="/api")
    app.dependency_overrides[api.get_repo_factory] = lambda: (
        lambda: FakeRepo(copy.deepcopy(BASE_DB))
    )
    app.dependency_overrides[api.get_llm] = lambda: None
    app.dependency_overrides[api.get_poi_provider_factory] = lambda: no_provider
    client = TestClient(app)

    r = client.post("/api/itinerary/generate", json={"trip_id": TRIP_ID})
    assert r.status_code == 401

    async def fake_verify(token, cfg, client=None):
        if token != "good":
            raise api.AuthError("bad")
        return OWNER

    monkeypatch.setattr(api, "verify_user", fake_verify)
    bad = client.post(
        "/api/itinerary/generate",
        json={"trip_id": TRIP_ID},
        headers={"Authorization": "Bearer nope"},
    )
    assert bad.status_code == 401
    ok = client.post(
        "/api/itinerary/generate",
        json={"trip_id": TRIP_ID},
        headers={"Authorization": "Bearer good"},
    )
    assert ok.status_code == 202


# ---- Task 3.2：需购票 / 需预约 ------------------------------------------------------


class RoutingLLM:
    """按 system prompt 区分是写理由还是判断购票 / 预约。"""

    def __init__(self):
        self.flag_asks = []

    async def complete_with_meta(self, messages, **kw):
        import json

        from app.llm.router import LLMResult

        user = json.loads(messages[1]["content"])
        if "items" not in user:  # pick_attractions：不推荐，走补位搜索
            body = {}
        elif "需要购票" in messages[0]["content"]:
            self.flag_asks.append([it["name"] for it in user["items"]])
            body = {"flags": {it["id"]: {"ticket": True, "reserve": False} for it in user["items"]}}
        else:
            body = {"reasons": {it["id"]: "顺路好逛" for it in user["items"]}}
        return LLMResult(
            text=json.dumps(body, ensure_ascii=False),
            tier="primary",
            provider="fake",
            model_requested="fake",
            model_returned="fake-model",
            latency_ms=1,
        )


def test_generation_flags_tickets_and_reuses_cached_judgements(env):
    from app.graph.booking_flags import FLAGS_KEY

    client, db, _ = env
    fake = FakeTokyoProvider()
    client.provider["factory"] = lambda trip, repo: fake
    llm = RoutingLLM()
    client.app.dependency_overrides[api.get_llm] = lambda: llm
    db["trips"][TRIP_ID].update(
        {"destination_city": "东京", "market": "overseas", "destination_country": "JP"}
    )
    # 之前判断过：不用买票、要预约。不管排进没排进行程，都不该再问 LLM
    db["poi_cache"] = [
        {
            "provider": "google",
            "poi_id": f"tokyo-{i}",
            "city": "东京",
            "category": None,
            "payload": {
                "needs_ticket": False,
                "needs_reservation": True,
                FLAGS_KEY: {"source": "llm"},
            },
        }
        for i in range(12)
        if i % 2 == 0
    ]

    r = client.post("/api/itinerary/generate", json={"trip_id": TRIP_ID})
    assert client.get(f"/api/agent/runs/{r.json()['run_id']}").json()["status"] == "succeeded"

    pois = [i for i in db["items"] if i["kind"] == "poi"]
    for item in pois:
        n = int(item["poi_id"].split("-")[1])
        expected = (False, True) if n % 2 == 0 else (True, False)
        assert (item["needs_ticket"], item["needs_reservation"]) == expected, item["poi_id"]

    asked = [name for batch in llm.flag_asks for name in batch]
    assert len(llm.flag_asks) == 1  # 一次批量
    assert all(int(name.removeprefix("东京景点")) % 2 == 1 for name in asked)

    # 新判断的写回 poi_cache，带标记，下次不再问
    cached = {row["poi_id"]: row["payload"] for row in db["poi_cache"]}
    for item in pois:
        payload = cached[item["poi_id"]]
        assert payload[FLAGS_KEY]
        assert payload["needs_ticket"] == item["needs_ticket"]
    stored = db["runs"][r.json()["run_id"]]["node_timings"]["booking_flags"]
    assert stored["cached"] == sum(1 for i in pois if int(i["poi_id"].split("-")[1]) % 2 == 0)
    assert stored["answered"] == len(asked)


def test_fixture_generation_does_not_ask_llm_for_flags(env):
    client, db, _ = env
    llm = RoutingLLM()
    client.app.dependency_overrides[api.get_llm] = lambda: llm
    r = client.post("/api/itinerary/generate", json={"trip_id": TRIP_ID})
    assert client.get(f"/api/agent/runs/{r.json()['run_id']}").json()["status"] == "succeeded"
    assert llm.flag_asks == []  # 成都 fixture 自带标记
    assert any(i["needs_ticket"] for i in db["items"] if i["kind"] == "poi")


# ---- Task 2.9：真实餐厅 ------------------------------------------------------------


class FakeTokyoWithFood(FakeTokyoProvider):
    async def nearby(self, lat, lng, radius_m, category, min_rating):
        return [
            ProviderPOI(
                provider="google",
                poi_id=f"food-{i}",
                name=f"拉面店{i}",
                category="restaurant",
                lat=lat + 0.001 * i,
                lng=lng,
                rating=4.5 + i / 100,
                review_count=500,
                raw={"photos": [{"name": "p"}]},
            )
            for i in range(20)
        ]


def test_generation_puts_real_restaurants_into_meals(env):
    client, db, _ = env
    client.provider["factory"] = lambda trip, repo: FakeTokyoWithFood()
    db["trips"][TRIP_ID].update(
        {"destination_city": "东京", "market": "overseas", "destination_country": "JP"}
    )
    r = client.post("/api/itinerary/generate", json={"trip_id": TRIP_ID})
    assert client.get(f"/api/agent/runs/{r.json()['run_id']}").json()["status"] == "succeeded"

    meals = [i for i in db["items"] if i["kind"] == "meal"]
    assert meals and all(m["poi_id"] and " · 拉面店" in m["title"] for m in meals)
    assert len({m["poi_id"] for m in meals}) == len(meals)  # 不重复
    assert {m["day_index"] for m in meals} == {1, 2, 3}
    for day in (1, 2, 3):  # 每天午饭晚饭都有
        titles = [m["title"] for m in meals if m["day_index"] == day]
        assert any(t.startswith("午餐") for t in titles) and any(
            t.startswith("晚餐") for t in titles
        )
    cached = {row["poi_id"] for row in db["poi_cache"]}
    assert {m["poi_id"] for m in meals} <= cached  # 封面图代理查得到
    stored = db["runs"][r.json()["run_id"]]["node_timings"]["restaurants"]
    assert stored["filled"] == len(meals)


# ---- Task 2.10：预算 ----------------------------------------------------------------


def test_generation_writes_budget_estimate(env):
    client, db, _ = env
    db["trips"][TRIP_ID].update({"party_size": 2, "currency": "CNY", "budget_cents": 1_000_000})
    r = client.post("/api/itinerary/generate", json={"trip_id": TRIP_ID})
    assert client.get(f"/api/agent/runs/{r.json()['run_id']}").json()["status"] == "succeeded"
    itin = db["itineraries"][-1]
    parts = itin["est_breakdown"]
    assert {"transport", "lodging", "tickets", "food", "complete"} <= set(parts)
    assert parts["lodging"] is None and parts["complete"] is False
    assert itin["est_total_cents"] == sum(
        parts[key] or 0 for key in ("transport", "lodging", "tickets", "food")
    )
    stored = db["runs"][r.json()["run_id"]]["node_timings"]["budget"]
    assert stored["over_budget"] is False and stored["per_person"] == itin["est_total_cents"] // 2


def test_budget_too_low_fails_fast_with_min_budget(env):
    client, db, _ = env
    db["trips"][TRIP_ID].update({"party_size": 2, "currency": "CNY", "budget_cents": 10_000})
    calls = []
    client.provider["factory"] = lambda trip, repo: calls.append(1)  # 不该走到拉候选
    r = client.post("/api/itinerary/generate", json={"trip_id": TRIP_ID})
    run = client.get(f"/api/agent/runs/{r.json()['run_id']}").json()
    assert run["status"] == "failed" and run["error_code"] == "BUDGET_INFEASIBLE"
    assert run["min_budget_cents"] > 10_000  # A 的生成中页面显示「至少需要约 X 元」
    assert calls == [] and db["items"] == []


def test_min_budget_only_shown_for_budget_failures(env):
    client, _, _ = env
    r = client.post("/api/itinerary/generate", json={"trip_id": TRIP_ID})
    assert client.get(f"/api/agent/runs/{r.json()['run_id']}").json()["min_budget_cents"] is None


# ---- Task 2.11：降级演示开关 ------------------------------------------------------------


def _tokyo(client, db, provider=None):
    client.provider["factory"] = lambda trip, repo: provider or FakeTokyoWithFood()
    db["trips"][TRIP_ID].update(
        {"destination_city": "东京", "market": "overseas", "destination_country": "JP"}
    )


def test_degrade_llm_never_calls_llm_but_still_generates(env):
    client, db, _ = env
    llm = RoutingLLM()
    client.app.dependency_overrides[api.get_llm] = lambda: llm
    _tokyo(client, db)
    r = client.post("/api/itinerary/generate", json={"trip_id": TRIP_ID, "degrade": "llm"})
    assert client.get(f"/api/agent/runs/{r.json()['run_id']}").json()["status"] == "succeeded"
    assert llm.flag_asks == []
    stored = db["runs"][r.json()["run_id"]]
    assert stored["model"] == "template" and stored["node_timings"]["degrade"] == "llm"
    assert stored["node_timings"]["candidates"]["source"] == "provider"  # 地图还在用
    assert any(i["kind"] == "meal" and i["poi_id"] for i in db["items"])  # 餐厅不靠 LLM


def test_degrade_offline_falls_back_to_fixture(env):
    client, db, _ = env
    used = []
    client.provider["factory"] = lambda trip, repo: used.append(1)  # 不该被调用
    r = client.post("/api/itinerary/generate", json={"trip_id": TRIP_ID, "degrade": "offline"})
    assert client.get(f"/api/agent/runs/{r.json()['run_id']}").json()["status"] == "succeeded"
    timings = db["runs"][r.json()["run_id"]]["node_timings"]
    assert timings["candidates"]["source"] == "fixture" and timings["degrade"] == "offline"
    assert used == []


def test_degrade_offline_city_without_fixture_fails_clearly(env):
    client, db, _ = env
    _tokyo(client, db)
    r = client.post("/api/itinerary/generate", json={"trip_id": TRIP_ID, "degrade": "offline"})
    run = client.get(f"/api/agent/runs/{r.json()['run_id']}").json()
    assert run["status"] == "failed" and run["error_code"] == "PROVIDER_UNAVAILABLE"


def test_degrade_rejects_unknown_values(env):
    client, _, _ = env
    r = client.post("/api/itinerary/generate", json={"trip_id": TRIP_ID, "degrade": "everything"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "VALIDATION_ERROR"


# ---- Task 2.7：补充说明 ---------------------------------------------------------------


def test_note_changes_pace_and_is_recorded(env):
    client, db, _ = env  # 不接 LLM：走规则解析
    _tokyo(client, db)
    r = client.post(
        "/api/itinerary/generate", json={"trip_id": TRIP_ID, "note": "带着老人，想多吃几顿拉面"}
    )
    assert client.get(f"/api/agent/runs/{r.json()['run_id']}").json()["status"] == "succeeded"
    per_day = {}
    for i in db["items"]:
        if i["kind"] == "poi":
            per_day[i["day_index"]] = per_day.get(i["day_index"], 0) + 1
    assert set(per_day.values()) == {
        3
    }  # chill：每天 3 个，排到下午两点半左右就收（11-16 前是 2 个，下午全空）
    intent = db["runs"][r.json()["run_id"]]["node_timings"]["intent"]
    assert intent["source"] == "rules" and intent["pace"] == "chill"
    assert intent["food_keywords"] == ["拉面"]
    assert db["runs"][r.json()["run_id"]]["node_timings"]["restaurants"]["preferred"] > 0


def test_note_too_long_is_rejected(env):
    client, _, _ = env
    r = client.post("/api/itinerary/generate", json={"trip_id": TRIP_ID, "note": "好" * 501})
    assert r.status_code == 422


# ---- Task 2.6：LangGraph 进度 ------------------------------------------------------------


def test_progress_is_reported_but_never_overwrites_the_result(env, monkeypatch):
    client, db, _ = env
    writes = []
    real = FakeRepo.update_run

    async def spy(self, run_id, values):
        if "current_node" in (values.get("node_timings") or {}):
            await asyncio.sleep(0.05)  # 线上每次写库 ~200ms：进度写入可能比生成本身还慢
        writes.append(values)
        await real(self, run_id, values)

    monkeypatch.setattr(FakeRepo, "update_run", spy)
    _tokyo(client, db)
    r = client.post("/api/itinerary/generate", json={"trip_id": TRIP_ID})
    run = client.get(f"/api/agent/runs/{r.json()['run_id']}").json()
    assert run["status"] == "succeeded" and run["current_node"] is None

    nodes = [
        w["node_timings"]["current_node"]
        for w in writes
        if "current_node" in (w.get("node_timings") or {})
    ]
    assert nodes[0] == "parse_intent" and "fetch_candidates" in nodes and "estimate_budget" in nodes
    assert writes[-1]["success"] is True  # 最后一次写的是结果，不是晚到的进度
    stored = db["runs"][r.json()["run_id"]]["node_timings"]
    assert "current_node" not in stored and set(stored["timing_ms"]["nodes"]) >= {
        "budget_gate",
        "parse_intent",
        "fetch_candidates",
        "insert_restaurants",
        "estimate_budget",
    }


def test_running_run_exposes_current_node(env):
    client, db, _ = env
    run_id = "00000000-0000-0000-0000-000000000077"
    db["runs"][run_id] = {
        "id": run_id,
        "trip_id": TRIP_ID,
        "success": False,
        "error_code": "running",
        "created_at": "2099-01-01T00:00:00+00:00",
        "node_timings": {"current_node": "schedule_days"},
    }
    run = client.get(f"/api/agent/runs/{run_id}").json()
    assert run["status"] == "running" and run["current_node"] == "schedule_days"
