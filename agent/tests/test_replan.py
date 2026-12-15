"""Task 3.1 replan：用成都 fixture 先生成一份真实行程写进假库，再对它做四种修改。

核心不变量：只动目标那一天；没被波及的站时间不变、也不出现在 affected_item_ids；
locked 的站不动；排不下返回 409 + 约定的错误码。
"""

import asyncio
import copy
import uuid
from datetime import date

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import itinerary as api
from app.api import replan as replan_api
from app.errors import install_error_handlers
from app.graph.persist import plan_to_item_rows
from app.graph.pipeline import chengdu_demo_ctx, plan_itinerary
from providers.models import POI as ProviderPOI

TRIP_ID = "0789ee4f-058b-41c8-8b91-167f0e083cb6"
ITIN_ID = "11111111-1111-4111-8111-111111111111"
RUN_ID = "22222222-2222-4222-8222-222222222222"
OWNER = "6c5ae630-f3b1-462c-9f94-77851288a1cc"
STRANGER = "84148146-5bc9-456a-801a-f20326b32944"


def _seed():
    from app.graph.models import load_fixture

    pois, _ = load_fixture("chengdu")
    ctx = chengdu_demo_ctx(date(2026, 10, 6), trip_id=TRIP_ID)  # 周二，博物馆都开门
    plan = plan_itinerary(ctx, pois)
    rows = plan_to_item_rows(plan, ITIN_ID)
    for i, r in enumerate(rows):
        r["id"] = str(uuid.UUID(int=i + 1))
        r["locked"] = False
        r["start_time"] = r["start_time"] + ":00"  # 模拟 Postgres time 列的返回格式
        r["end_time"] = r["end_time"] + ":00"
    return {
        "trips": {
            TRIP_ID: {
                "id": TRIP_ID,
                "owner_id": OWNER,
                "destination_city": "成都",
                "market": "domestic",
                "start_date": "2026-10-06",
                "end_date": "2026-10-08",
                "base_lat": None,
                "base_lng": None,
                "dest_lat": None,
                "dest_lng": None,
            }
        },
        "members": {(TRIP_ID, OWNER)},
        "itineraries": {
            ITIN_ID: {"id": ITIN_ID, "trip_id": TRIP_ID, "is_active": True, "agent_run_id": RUN_ID}
        },
        "runs": {RUN_ID: {"id": RUN_ID, "node_timings": {"base": [ctx.base_lat, ctx.base_lng]}}},
        "items": rows,
        "poi_cache": [],
        "fixture_pois": pois,
    }


SEED = _seed()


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

    async def get_itinerary(self, itinerary_id):
        return self.db["itineraries"].get(itinerary_id)

    async def get_run(self, run_id):
        return copy.deepcopy(self.db["runs"].get(run_id))

    async def update_run(self, run_id, values):
        self.db["runs"][run_id].update(copy.deepcopy(values))

    async def list_items(self, itinerary_id):
        rows = [r for r in self.db["items"] if r["itinerary_id"] == itinerary_id]
        return copy.deepcopy(sorted(rows, key=lambda r: (r["day_index"], r["sort_order"])))

    async def get_cached_poi(self, provider, poi_id):
        return next(
            (
                row["payload"]
                for row in self.db["poi_cache"]
                if row["provider"] == provider and row["poi_id"] == poi_id
            ),
            None,
        )

    async def update_item(self, item_id, values, *, returning=False):
        row = next(r for r in self.db["items"] if r["id"] == item_id)
        row.update(values, updated_at="by-trigger")  # 模拟 updated_at 触发器
        return copy.deepcopy(row) if returning else None

    async def insert_items(self, rows):
        new = [{**row, "id": str(uuid.uuid4())} for row in rows]
        self.db["items"].extend(new)
        return copy.deepcopy(new)

    async def delete_items(self, item_ids):
        self.db["items"] = [r for r in self.db["items"] if r["id"] not in item_ids]

    async def cache_pois(self, rows):
        # 和真实的 ignore-duplicates 一致：已有的 (provider, poi_id) 不覆盖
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


class FakeNearby:
    def __init__(self, pois, named=None):
        self.pois = pois
        self.named = named or {}  # 按名字搜（AI 对话「换成故宫」）：关键词 → 结果
        self.calls = []

    async def nearby(self, lat, lng, radius_m, category, min_rating):
        # 真实的 nearby 返回的是搜索点附近的店；固定坐标会被「离前后景点 3km 内」挡掉（meal_rules）
        self.calls.append((radius_m, category, min_rating))
        return [p.model_copy(update={"lat": lat, "lng": lng}) for p in self.pois]

    async def search(self, city, category, keyword, limit):
        self.calls.append(("search", category, keyword))
        return self.named.get(keyword, [])[:limit]


def ppoi(poi_id, lat=30.66, lng=104.06, rating=4.6, category="attraction", name=None, minutes=60):
    # 游玩时长默认 1 小时：fixture 的行程按真实路程排得比较满（11-20 起步行 / 打车分开估），
    # 换上一个 90 分钟的默认景点就会把后面的景点挤到闭馆之后
    return ProviderPOI(
        provider="amap",
        poi_id=poi_id,
        name=name or poi_id,
        category=category,
        lat=lat,
        lng=lng,
        rating=rating,
        avg_duration_min=minutes,
    )


@pytest.fixture
def env():
    db = copy.deepcopy(SEED)
    who = {"user": OWNER}
    nearby = {"provider": FakeNearby([])}
    app = FastAPI()
    install_error_handlers(app)
    app.include_router(replan_api.router, prefix="/api")
    app.dependency_overrides[api.current_user] = lambda: who["user"]
    app.dependency_overrides[api.get_repo_factory] = lambda: lambda: FakeRepo(db)
    app.dependency_overrides[api.get_poi_provider_factory] = lambda: (
        lambda trip, repo: nearby["provider"]
    )
    nearby["llm"] = None  # 后台判断购票 / 预约用；默认不接 LLM
    app.dependency_overrides[api.get_llm] = lambda: nearby["llm"]
    return TestClient(app), db, who, nearby


def day_pois(db, day):
    return [
        r
        for r in sorted(db["items"], key=lambda r: r["sort_order"])
        if r["day_index"] == day and r["kind"] == "poi"
    ]


def snapshot(db):
    return {r["id"]: (r["day_index"], r["start_time"][:5], r["end_time"][:5]) for r in db["items"]}


def post(client, **body):
    return client.post("/api/itinerary/replan", json={"itinerary_id": ITIN_ID, **body})


# ---- remove ---------------------------------------------------------------------


def test_remove_last_stop_only_touches_that_day(env):
    client, db, _, _ = env
    before = snapshot(db)
    target = day_pois(db, 2)[-1]
    r = post(client, action="remove", item_id=target["id"])
    assert r.status_code == 200, r.json()
    body = r.json()
    assert body["item"] is None
    assert target["id"] in body["affected_item_ids"]
    assert all(row["id"] != target["id"] for row in db["items"])
    after = snapshot(db)
    for item_id, (day, start, end) in before.items():
        if day != 2:
            assert after[item_id] == (day, start, end)  # 别的天一点不动
    # 前面的站时间不变，也不出现在 affected 里
    for row in day_pois(db, 2):
        assert before[row["id"]] == after[row["id"]]
        assert row["id"] not in body["affected_item_ids"]


def test_remove_first_stop_pulls_later_stops_earlier(env):
    client, db, _, _ = env
    first, *rest = day_pois(db, 1)
    before = {r["id"]: r["start_time"][:5] for r in rest}
    r = post(client, action="remove", item_id=first["id"])
    assert r.status_code == 200, r.json()
    for row in day_pois(db, 1):
        assert row["start_time"][:5] <= before[row["id"]]
    orders = [row["sort_order"] for row in db["items"] if row["day_index"] == 1]
    assert sorted(orders) == list(range(len(orders)))  # sort_order 重新连续


# ---- replace --------------------------------------------------------------------


def test_replace_updates_same_row_with_nearby_poi(env):
    client, db, _, nearby = env
    target = day_pois(db, 1)[1]
    existing = target["poi_id"]
    nearby["provider"] = FakeNearby(
        [
            ppoi(existing, lat=target["lat"], lng=target["lng"]),  # 原景点本身，必须排除
            ppoi("closed-one", name="某景点(暂停开放)", lat=target["lat"], lng=target["lng"]),
            ppoi("noodle", category="restaurant", lat=target["lat"], lng=target["lng"]),
            ppoi("new-sight", lat=target["lat"] + 0.002, lng=target["lng"], rating=4.7),
        ]
    )
    r = post(client, action="replace", item_id=target["id"], reason="太远了")
    assert r.status_code == 200, r.json()
    body = r.json()
    assert body["item"]["id"] == target["id"]  # 原地更新，卡片直接翻转
    assert body["item"]["poi_id"] == "new-sight"
    assert body["item"]["notes"]  # 模板理由，不调 LLM
    assert target["id"] in body["affected_item_ids"]
    assert nearby["provider"].calls[0] == (3000, "attraction", 4.0)  # 之后是给占位饭点找餐厅
    assert any(row["poi_id"] == "new-sight" for row in db["poi_cache"])  # 封面图要用


def test_replace_without_candidates_is_409(env):
    client, db, _, _ = env
    target = day_pois(db, 1)[0]
    r = post(client, action="replace", item_id=target["id"])
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "NO_ALTERNATIVE"


# ---- shift_time -----------------------------------------------------------------


def test_shift_time_pins_target_and_reflows(env):
    client, db, _, _ = env
    first, *_, last = day_pois(db, 3)  # 第 3 天周四：人民公园 … 杜甫草堂（9:00-18:00，90 分钟）
    before_first = first["start_time"][:5]
    r = post(client, action="shift_time", item_id=last["id"], start_time="16:00")
    assert r.status_code == 200, r.json()
    assert r.json()["item"]["start_time"][:5] == "16:00"
    assert r.json()["item"]["end_time"][:5] == "17:30"
    assert last["id"] in r.json()["affected_item_ids"]
    assert first["id"] not in r.json()["affected_item_ids"]
    assert next(x for x in db["items"] if x["id"] == first["id"])["start_time"][:5] == before_first


def test_shift_time_that_previous_stops_cannot_reach_is_409(env):
    client, db, _, _ = env
    second = day_pois(db, 3)[1]  # 武侯祠排在人民公园（到 10:08）后面，9:30 赶不上
    r = post(client, action="shift_time", item_id=second["id"], start_time="09:30")
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "DAY_FULL"


def test_shift_time_outside_day_is_409(env):
    client, db, _, _ = env
    target = day_pois(db, 1)[0]
    r = post(client, action="shift_time", item_id=target["id"], start_time="23:00")
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "DAY_FULL"


def test_shift_time_requires_hhmm(env):
    client, db, _, _ = env
    target = day_pois(db, 1)[0]
    r = post(client, action="shift_time", item_id=target["id"], start_time="7pm")
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "VALIDATION_ERROR"


# ---- insert ---------------------------------------------------------------------


def _cache(db, p: ProviderPOI):
    db["poi_cache"].append(
        {"provider": p.provider, "poi_id": p.poi_id, "payload": p.model_dump(mode="json")}
    )


def test_insert_adds_new_row_on_requested_day(env):
    client, db, _, _ = env
    anchor = day_pois(db, 2)[0]
    _cache(db, ppoi("ranked-1", lat=anchor["lat"] + 0.003, lng=anchor["lng"]))
    n_before = len(day_pois(db, 2))
    r = post(client, action="insert", provider="amap", poi_id="ranked-1", day_index=2)
    assert r.status_code == 200, r.json()
    item = r.json()["item"]
    assert item["poi_id"] == "ranked-1" and item["day_index"] == 2  # day_index 从 1 开始
    assert item["id"] in r.json()["affected_item_ids"]
    assert len(day_pois(db, 2)) == n_before + 1


def test_insert_when_day_is_full_is_409(env):
    client, db, _, _ = env
    _cache(db, ppoi("far", lat=31.5, lng=104.06))  # 远在 90km 外，当天通勤超限
    r = post(client, action="insert", provider="amap", poi_id="far", day_index=1)
    assert r.status_code == 409
    assert r.json()["error"] == {
        "code": "DAY_FULL",
        "message": "这一天排不下了，换一天试试",
        "retriable": False,
    }


def test_insert_validation(env):
    client, db, _, _ = env
    existing = day_pois(db, 1)[0]["poi_id"]
    _cache(db, ppoi(existing))
    assert post(client, action="insert", provider="amap", poi_id="x").status_code == 422
    r = post(client, action="insert", provider="amap", poi_id="x", day_index=9)
    assert r.json()["error"]["code"] == "VALIDATION_ERROR"
    r = post(client, action="insert", provider="amap", poi_id="nope", day_index=1)
    assert r.status_code == 404
    r = post(client, action="insert", provider="amap", poi_id=existing, day_index=1)
    assert r.json()["error"]["code"] == "ALREADY_IN_ITINERARY"


# ---- locked / 权限 -----------------------------------------------------------------


def test_locked_item_is_never_moved_or_reported(env):
    client, db, _, _ = env
    first, second, *_ = day_pois(db, 1)
    second_row = next(r for r in db["items"] if r["id"] == second["id"])
    second_row["locked"] = True
    before = (second["start_time"][:5], second["end_time"][:5])

    r = post(client, action="remove", item_id=first["id"])
    assert r.status_code == 200, r.json()
    after = next(r for r in db["items"] if r["id"] == second["id"])
    assert (after["start_time"][:5], after["end_time"][:5]) == before
    assert second["id"] not in r.json()["affected_item_ids"]

    r = post(client, action="replace", item_id=second["id"])
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "ITEM_LOCKED"


def test_non_member_and_unknown_ids_are_404(env):
    client, db, who, _ = env
    target = day_pois(db, 1)[0]
    r = post(client, action="remove", item_id=str(uuid.uuid4()))
    assert r.status_code == 404
    who["user"] = STRANGER
    r = post(client, action="remove", item_id=target["id"])
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "NOT_FOUND"


# ---- 用餐行（11-03 真机测试 #4 / A 的 #74） -------------------------------------------


def rpoi(poi_id, lat=30.66, lng=104.06, rating=4.6, name=None, typecode="050100", reviews=200):
    """高德餐厅：category 不可信（#63），按 typecode 认。"""
    return ProviderPOI(
        provider="amap",
        poi_id=poi_id,
        name=name or poi_id,
        category="attraction",
        lat=lat,
        lng=lng,
        rating=rating,
        review_count=reviews,
        raw={"typecode": typecode},
    )


def meal_row(db, day, prefix):
    return next(
        r
        for r in db["items"]
        if r["day_index"] == day and r["kind"] == "meal" and r["title"].startswith(prefix)
    )


def cache(db, p):
    db["poi_cache"].append({"provider": p.provider, "poi_id": p.poi_id, "payload": p.model_dump()})


def test_meal_remove_deletes_row_and_later_replans_do_not_bring_it_back(env):
    client, db, _, _ = env
    lunch = meal_row(db, 1, "午餐")
    r = post(client, action="remove", item_id=lunch["id"])
    assert r.status_code == 200, r.json()
    assert r.json()["affected_item_ids"] == [lunch["id"]]
    assert all(x["id"] != lunch["id"] for x in db["items"])
    # 同一天再删一个景点，排期会重算饭点，但删掉的午餐不能自己长回来
    r = post(client, action="remove", item_id=day_pois(db, 1)[-1]["id"])
    assert r.status_code == 200, r.json()
    assert not any(
        x["day_index"] == 1 and x["kind"] == "meal" and x["title"].startswith("午餐")
        for x in db["items"]
    )


def test_meal_replace_swaps_restaurant_in_place_and_keeps_time(env):
    client, db, _, nearby = env
    lunch = meal_row(db, 1, "午餐")
    before = (lunch["start_time"], lunch["end_time"])
    nearby["provider"] = FakeNearby(
        [
            rpoi("kfc", name="肯德基(春熙路店)", rating=4.9),  # 快餐，不算一顿饭
            rpoi("tea", typecode="050700", rating=4.9),  # 冷饮
            rpoi("ok", name="陈麻婆豆腐", rating=4.5),
            rpoi("best", name="蜀九香火锅", rating=4.8),
        ]
    )
    r = post(client, action="replace", item_id=lunch["id"], constraints={"category": "restaurant"})
    assert r.status_code == 200, r.json()
    item = r.json()["item"]
    assert item["id"] == lunch["id"] and item["kind"] == "meal"
    assert (item["title"], item["poi_id"]) == ("午餐 · 蜀九香火锅", "best")
    assert (item["start_time"], item["end_time"]) == before
    assert nearby["provider"].calls[0] == (2000, "restaurant", 4.0)  # 之后是给另一顿占位找餐厅
    assert any(row["poi_id"] == "best" for row in db["poi_cache"])  # 封面图要用


def test_meal_replace_skips_places_closed_at_mealtime(env):
    client, db, _, nearby = env
    lunch = meal_row(db, 1, "午餐")
    night = rpoi("night", rating=4.9)
    night.opening_hours = {
        k: [["17:00", "23:00"]] for k in ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
    }
    nearby["provider"] = FakeNearby([night])
    r = post(client, action="replace", item_id=lunch["id"])
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "NO_ALTERNATIVE"


def test_meal_shift_time_is_rejected(env):
    client, db, _, _ = env
    lunch = meal_row(db, 1, "午餐")
    r = post(client, action="shift_time", item_id=lunch["id"], start_time="14:00")
    assert r.status_code == 422


def test_insert_restaurant_fills_placeholder_meal_not_a_sight_card(env):
    client, db, _, _ = env
    lunch = meal_row(db, 2, "午餐")
    n_pois = len(day_pois(db, 2))
    r0 = rpoi("hotpot", name="小龙坎火锅")
    cache(db, r0)
    r = post(client, action="insert", provider="amap", poi_id="hotpot", day_index=2)
    assert r.status_code == 200, r.json()
    item = r.json()["item"]
    assert item["id"] == lunch["id"] and item["kind"] == "meal"  # 填进原来的午餐占位
    assert item["title"] == "午餐 · 小龙坎火锅"
    assert len(day_pois(db, 2)) == n_pois  # 没有多出一张景点卡


def test_insert_restaurant_as_requested_dinner(env):
    client, db, _, _ = env
    dinner = meal_row(db, 1, "晚餐")
    cache(db, rpoi("bbq", name="烧烤王"))
    r = post(client, action="insert", provider="amap", poi_id="bbq", day_index=1, meal="dinner")
    assert r.status_code == 200, r.json()
    assert r.json()["item"]["id"] == dinner["id"]
    assert r.json()["item"]["title"] == "晚餐 · 烧烤王"


def test_insert_restaurant_brings_back_a_removed_meal(env):
    client, db, _, _ = env
    lunch = meal_row(db, 1, "午餐")
    assert post(client, action="remove", item_id=lunch["id"]).status_code == 200
    cache(db, rpoi("noodle", name="甜水面"))
    r = post(client, action="insert", provider="amap", poi_id="noodle", day_index=1, meal="lunch")
    assert r.status_code == 200, r.json()
    item = r.json()["item"]
    assert item["kind"] == "meal" and item["title"] == "午餐 · 甜水面"
    assert item["id"] in r.json()["affected_item_ids"]


def test_insert_same_restaurant_twice_is_rejected(env):
    client, db, _, _ = env
    cache(db, rpoi("hotpot", name="小龙坎火锅"))
    assert (
        post(client, action="insert", provider="amap", poi_id="hotpot", day_index=1).status_code
        == 200
    )
    r = post(client, action="insert", provider="amap", poi_id="hotpot", day_index=2)
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "ALREADY_IN_ITINERARY"


# ---- 性能相关（Task 3.1 提速） -----------------------------------------------------


def test_replace_returns_row_from_db_not_a_reread(env):
    """返回的 item 来自 PATCH return=representation：带触发器写的 updated_at，且不需要再查一次。"""
    client, db, _, nearby = env
    target = day_pois(db, 1)[1]
    nearby["provider"] = FakeNearby(
        [ppoi("new-sight", lat=target["lat"] + 0.002, lng=target["lng"])]
    )
    r = post(client, action="replace", item_id=target["id"])
    assert r.status_code == 200, r.json()
    assert r.json()["item"]["updated_at"] == "by-trigger"
    assert r.json()["item"] == next(x for x in db["items"] if x["id"] == target["id"])


def test_server_timing_header_has_each_stage(env):
    client, db, _, nearby = env
    target = day_pois(db, 1)[1]
    nearby["provider"] = FakeNearby(
        [ppoi("new-sight", lat=target["lat"] + 0.002, lng=target["lng"])]
    )
    r = post(client, action="replace", item_id=target["id"])
    names = [part.split(";")[0] for part in r.headers["Server-Timing"].split(", ")]
    # 这一天还有占位饭点（fixture 生成时没有餐厅），所以多一段 meals
    assert names == ["read", "validate", "nearby", "plan", "write", "meals", "app"]


def test_reads_run_concurrently(env):
    """读库不能退回成一个接一个：同时在途的读请求至少 2 个。"""
    client, db, _, _ = env
    state = {"inflight": 0, "peak": 0}

    class SlowRepo(FakeRepo):
        pass

    for name in ("get_itinerary", "list_items", "is_member", "get_trip", "get_run"):
        original = getattr(FakeRepo, name)

        async def slow(self, *a, _orig=original, **kw):
            state["inflight"] += 1
            state["peak"] = max(state["peak"], state["inflight"])
            await asyncio.sleep(0.01)
            try:
                return await _orig(self, *a, **kw)
            finally:
                state["inflight"] -= 1

        setattr(SlowRepo, name, slow)

    client.app.dependency_overrides[api.get_repo_factory] = lambda: lambda: SlowRepo(db)
    target = day_pois(db, 2)[-1]
    r = post(client, action="remove", item_id=target["id"])
    assert r.status_code == 200, r.json()
    assert state["peak"] >= 3  # 第 2 轮：is_member / get_trip / get_run 同时在途


def test_shift_time_to_same_time_still_returns_item(env):
    """目标行没变化时不发 PATCH，item 用读到的旧行，不能是 null。"""
    client, db, _, _ = env
    last = day_pois(db, 3)[-1]
    r = post(client, action="shift_time", item_id=last["id"], start_time=last["start_time"][:5])
    assert r.status_code == 200, r.json()
    assert r.json()["item"]["id"] == last["id"]


# ---- Task 3.2：新景点的需购票 / 需预约在响应之后补 ---------------------------------


class FlagLLM:
    def __init__(self, ticket=True, reserve=True):
        self.ticket, self.reserve, self.asked = ticket, reserve, []

    async def complete_with_meta(self, messages, **kw):
        import json

        from app.llm.router import LLMResult

        items = json.loads(messages[1]["content"])["items"]
        self.asked.extend(it["name"] for it in items)
        flags = {it["id"]: {"ticket": self.ticket, "reserve": self.reserve} for it in items}
        return LLMResult(
            text=json.dumps({"flags": flags}),
            tier="primary",
            provider="fake",
            model_requested="fake",
            model_returned="fake",
            latency_ms=1,
        )


def test_replace_flags_new_poi_after_response(env):
    from app.graph.booking_flags import FLAGS_KEY

    client, db, _, nearby = env
    target = day_pois(db, 1)[1]
    nearby["provider"] = FakeNearby(
        [ppoi("new-sight", lat=target["lat"] + 0.002, lng=target["lng"])]
    )
    nearby["llm"] = FlagLLM()
    r = post(client, action="replace", item_id=target["id"])
    assert r.status_code == 200, r.json()
    assert r.json()["item"]["needs_ticket"] is False  # 响应里还没有：不等 LLM
    row = next(x for x in db["items"] if x["id"] == target["id"])
    assert (row["needs_ticket"], row["needs_reservation"]) == (True, True)  # 后台补上了
    cached = next(c for c in db["poi_cache"] if c["poi_id"] == "new-sight")
    assert cached["payload"][FLAGS_KEY] and cached["payload"]["needs_ticket"] is True
    assert nearby["llm"].asked == ["new-sight"]


def test_insert_from_flagged_cache_needs_no_llm(env):
    from app.graph.booking_flags import FLAGS_KEY

    client, db, _, nearby = env
    anchor = day_pois(db, 2)[0]
    p = ppoi("ranked-1", lat=anchor["lat"] + 0.003, lng=anchor["lng"])
    payload = {**p.model_dump(mode="json"), "needs_ticket": True, FLAGS_KEY: {"source": "llm"}}
    db["poi_cache"].append({"provider": "amap", "poi_id": "ranked-1", "payload": payload})
    nearby["llm"] = FlagLLM(ticket=False)
    r = post(client, action="insert", provider="amap", poi_id="ranked-1", day_index=2)
    assert r.status_code == 200, r.json()
    assert r.json()["item"]["needs_ticket"] is True  # 榜单那边判断过，插入时直接带上
    assert nearby["llm"].asked == []


def test_flagging_failure_does_not_break_replan(env):
    client, db, _, nearby = env
    target = day_pois(db, 1)[1]
    nearby["provider"] = FakeNearby(
        [ppoi("new-sight", lat=target["lat"] + 0.002, lng=target["lng"])]
    )

    class Boom:
        async def complete_with_meta(self, *a, **kw):
            raise RuntimeError("boom")

    nearby["llm"] = Boom()
    r = post(client, action="replace", item_id=target["id"])
    assert r.status_code == 200


# ---- Task 2.9：重排时间不丢已选的餐厅 -------------------------------------------------


def test_remove_keeps_chosen_restaurant_and_only_moves_its_time(env):
    client, db, _, _ = env
    lunch = next(r for r in db["items"] if r["day_index"] == 1 and r["title"] == "午餐")
    lunch.update({"title": "午餐 · 陈麻婆豆腐", "poi_id": "chen", "lat": 30.67, "lng": 104.05})
    first = day_pois(db, 1)[0]
    r = post(client, action="remove", item_id=first["id"])
    assert r.status_code == 200, r.json()
    after = next(x for x in db["items"] if x["id"] == lunch["id"])  # 同一行，没被删了重建
    assert (after["title"], after["poi_id"]) == ("午餐 · 陈麻婆豆腐", "chen")
    assert (
        sum(
            1
            for x in db["items"]
            if x["day_index"] == 1 and x["kind"] == "meal" and x["title"].startswith("午餐")
        )
        == 1
    )
