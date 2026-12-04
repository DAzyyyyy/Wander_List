"""Task 3.3 榜单：搜索方式、排序、过滤、poi_cache 写入、进程内缓存、错误格式。

数据形状参照 2026-10-24 对成都 / 东京的真实诊断（高德 typecode、Google 中文城市名只回 1 条）。
"""

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import itinerary as api
from app.api import rankings as rankings_api
from app.errors import install_error_handlers
from providers import ProviderError
from providers.models import POI


def amap(poi_id, rating=4.5, typecode="110200", name=None):
    # B 的高德 Provider 把 category 一律判成 attraction（真实数据就是这样），只有 typecode 可信
    return POI(
        provider="amap",
        poi_id=poi_id,
        name=name or poi_id,
        category="attraction",
        lat=30.66,
        lng=104.06,
        rating=rating,
        raw={"typecode": typecode},
    )


def google(poi_id, rating=4.5, reviews=1000, category="attraction"):
    return POI(
        provider="google",
        poi_id=poi_id,
        name=poi_id,
        category=category,
        lat=35.68,
        lng=139.76,
        rating=rating,
        review_count=reviews,
        raw={"secret": "x"},
    )


class FakeSearch:
    def __init__(self, by_keyword=None, error=None):
        self.by_keyword, self.error, self.calls = by_keyword or {}, error, []

    async def search(self, city, category, keyword, limit):
        self.calls.append((city, category, keyword, limit))
        if self.error:
            raise self.error
        return self.by_keyword.get(keyword, [])


class FakeRepo:
    def __init__(self, state):
        self.state = state

    async def cache_pois(self, rows):
        self.state["cached"].extend(rows)

    async def get_cached_payloads(self, provider, poi_ids):
        return {
            r["poi_id"]: r["payload"]
            for r in self.state["cached"]
            if r["provider"] == provider and r["poi_id"] in poi_ids
        }

    async def update_cached_payload(self, provider, poi_id, payload):
        for r in self.state["cached"]:
            if r["provider"] == provider and r["poi_id"] == poi_id:
                r["payload"] = payload

    async def aclose(self):
        self.state["closed"] += 1


@pytest.fixture
def env():
    rankings_api._cache.clear()
    state = {"provider": FakeSearch(), "trips": [], "cached": [], "closed": 0}
    app = FastAPI()
    install_error_handlers(app)
    app.include_router(rankings_api.router, prefix="/api")
    app.dependency_overrides[api.current_user] = lambda: "u1"
    app.dependency_overrides[api.get_repo_factory] = lambda: lambda: FakeRepo(state)

    def factory(trip, repo):
        state["trips"].append(trip)
        return state["provider"]

    app.dependency_overrides[api.get_poi_provider_factory] = lambda: factory
    state["llm"] = None
    app.dependency_overrides[api.get_llm] = lambda: state["llm"]
    yield TestClient(app), state
    rankings_api._cache.clear()


def get(client, **params):
    return client.get("/api/rankings", params={"city": "成都", "type": "attraction", **params})


def ids(r):
    return [p["poi_id"] for p in r.json()["items"]]


# ---- 高德 ---------------------------------------------------------------------------


def test_amap_attractions_use_hot_keywords_and_rank_by_scenic_level(env):
    client, state = env
    state["provider"] = FakeSearch(
        {
            "热门景点": [
                amap("wenshu", 4.8, "110205", "文殊院"),
                amap("panda", 4.8, "110202", "成都大熊猫繁育研究基地"),
                amap("park", 4.9, "110101", "交子公园"),
                amap("jinli", 4.8, "110200", "锦里古街"),
            ],
            "5A景区": [
                amap("qingcheng", 4.7, "110201", "青城山景区"),
                amap("panda", 4.8, "110202"),
            ],
        }
    )
    r = get(client)
    assert r.status_code == 200, r.json()
    # 世界遗产 / 国家级 > 其他风景名胜 > 公园；同级按评分，再同分保持热门顺序；panda 去重
    assert ids(r) == ["panda", "qingcheng", "wenshu", "jinli", "park"]
    assert state["trips"] == [{"market": None}]  # 不传 market 按国内 → 高德
    assert sorted(c[2] for c in state["provider"].calls) == ["5A景区", "热门景点"]
    assert all(c[0] == "成都" and c[3] == 25 for c in state["provider"].calls)


def test_amap_restaurants_filtered_by_typecode_not_category(env):
    client, state = env
    state["provider"] = FakeSearch(
        {
            "美食": [
                amap("hotpot", 4.5, "050117", "蛮涮自助小火锅"),
                amap("hotel", 4.8, "100103|050000", "凤凰湖天泉酒店"),  # 主分类是酒店
                amap("chuan", 4.7, "050102", "悦百味·品质川菜"),
            ]
        }
    )
    r = get(client, type="restaurant")
    assert ids(r) == ["chuan", "hotpot"]
    assert [c[2] for c in state["provider"].calls] == ["美食"]


def test_filters_blocklist_stations_and_non_scenic(env):
    client, state = env
    state["provider"] = FakeSearch(
        {
            "热门景点": [
                amap("ok", 4.5),
                amap("lot", 4.9, name="宽窄巷子停车场"),
                amap("closed", 4.9, name="某博物馆(暂停开放)"),
                amap("metro", 4.9, name="金沙博物馆站"),
                amap("noodle", 4.9, "050100"),
            ]
        }
    )
    assert ids(get(client)) == ["ok"]


# ---- Google -------------------------------------------------------------------------


def test_google_uses_english_city_and_weights_reviews(env):
    client, state = env
    state["provider"] = FakeSearch(
        {
            None: [
                google("few-reviews", rating=5.0, reviews=3),
                google(
                    "tower", rating=4.5, reviews=90000, category="shopping"
                ),  # 东京塔真实就是这样
                google("sensoji", rating=4.6, reviews=80000),
            ]
        }
    )
    r = get(client, city="东京", market="overseas")
    assert r.status_code == 200, r.json()
    assert ids(r) == ["sensoji", "tower", "few-reviews"]
    assert state["provider"].calls == [("Tokyo", "attraction", None, 20)]
    assert state["trips"] == [{"market": "overseas"}]


# ---- 缓存与返回格式 -------------------------------------------------------------------


def test_results_written_to_poi_cache_and_cached_in_process(env):
    client, state = env
    state["provider"] = FakeSearch({"热门景点": [amap("a", 4.8), amap("b", 4.6)]})
    first = get(client, limit=1)
    assert ids(first) == ["a"]
    # 全部排好的结果都写进 poi_cache，加入行程 / 封面图才查得到
    assert [(r["provider"], r["poi_id"], r["category"]) for r in state["cached"]] == [
        ("amap", "a", None),
        ("amap", "b", None),
    ]
    n_calls = len(state["provider"].calls)
    second = get(client, limit=5)  # 命中进程内缓存：不再搜，limit 照常生效
    assert ids(second) == ["a", "b"]
    assert len(state["provider"].calls) == n_calls


def test_empty_result_is_not_cached(env):
    client, state = env
    assert ids(get(client)) == []
    state["provider"] = FakeSearch({"热门景点": [amap("a")]})
    assert ids(get(client)) == ["a"]


def test_items_match_poi_schema_without_raw(env):
    client, state = env
    state["provider"] = FakeSearch({"热门景点": [amap("ok")]})
    item = get(client).json()["items"][0]
    assert "raw" not in item
    assert {"provider", "poi_id", "name", "category", "lat", "lng", "rating"} <= item.keys()
    assert item["provider"] == "amap"  # 加入行程时原样传给 replan insert


def test_validation_errors_use_agent_error_format(env):
    client, _ = env
    r = client.get("/api/rankings", params={"city": "成都", "type": "hotel"})
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "VALIDATION_ERROR"
    assert client.get("/api/rankings", params={"type": "attraction"}).status_code == 422
    assert get(client, limit=0).status_code == 422
    assert get(client, limit=26).status_code == 422
    assert get(client, market="moon").status_code == 422


@pytest.mark.parametrize(
    "error",
    [
        ProviderError("PROVIDER_TIMEOUT", "高德超时", status_code=504, retriable=True),
        httpx.ConnectError("supabase down"),
    ],
)
def test_provider_failure_is_logged_and_retriable_504(env, error, caplog):
    client, state = env
    state["provider"] = FakeSearch(error=error)
    r = get(client)
    assert r.status_code == 504
    assert r.json()["error"] == {
        "code": "PROVIDER_TIMEOUT",
        "message": "地图服务暂时不可用，稍后再试",
        "retriable": True,
    }
    assert state["closed"] == 1
    assert "rankings_failed provider=amap city=成都" in caplog.text


def test_requires_auth():
    app = FastAPI()
    install_error_handlers(app)
    app.include_router(rankings_api.router, prefix="/api")
    r = TestClient(app).get("/api/rankings", params={"city": "成都", "type": "attraction"})
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "UNAUTHENTICATED"


# ---- Task 3.2：榜单的需购票 / 需预约在后台补 -----------------------------------------


def test_flags_filled_in_background_and_shown_on_next_request(env):
    from app.graph.booking_flags import FLAGS_KEY
    from tests.test_replan import FlagLLM

    client, state = env
    state["provider"] = FakeSearch({"热门景点": [amap("panda", 4.8, "110202", "大熊猫基地")]})
    state["llm"] = FlagLLM(ticket=True, reserve=True)
    first = get(client).json()["items"][0]
    assert first["needs_ticket"] is False  # 第一次不等 LLM
    second = get(client).json()["items"][0]  # 命中进程内缓存，对象已被后台改过
    assert (second["needs_ticket"], second["needs_reservation"]) == (True, True)
    row = next(r for r in state["cached"] if r["poi_id"] == "panda")
    assert row["payload"][FLAGS_KEY] and row["payload"]["needs_ticket"] is True
    assert state["llm"].asked == ["大熊猫基地"]  # 只问了一次


def test_community_place_search_uses_keyword_and_caches_for_photo_proxy(env):
    client, state = env
    state['provider'] = FakeSearch({'断桥残雪': [amap('bridge', name='断桥残雪')]})
    response = client.get('/api/community/place-search', params={'city': '杭州', 'keyword': '断桥残雪'})
    assert response.status_code == 200
    assert response.json()['items'][0]['name'] == '断桥残雪'
    assert 'raw' not in response.json()['items'][0]
    assert state['provider'].calls == [('杭州', 'any', '断桥残雪', 20)]
    assert state['cached'][0]['poi_id'] == 'bridge'
    assert state['closed'] == 1
    assert state['trips'][-1] == {'market': None}  # 不传按国内，跟 rankings() 一致


def test_community_place_search_overseas_routes_to_google_not_amap(env):
    # 回归测试：之前这里硬编码 market='domestic'，分享的海外行程（比如东京）搜景点
    # 会一律走高德，查不到结果，照片一直是占位图。
    client, state = env
    state['provider'] = FakeSearch({'东京塔': [google('tokyo-tower', category='shopping')]})
    response = client.get(
        '/api/community/place-search',
        params={'city': 'Tokyo', 'keyword': '东京塔', 'market': 'overseas'},
    )
    assert response.status_code == 200
    assert response.json()['items'][0]['name'] == 'tokyo-tower'
    assert state['trips'][-1] == {'market': 'overseas'}
