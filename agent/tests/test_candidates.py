"""Task 2.7 fetch_candidates：去重、兴趣打标签、营业时间归一、分类过滤、失败处理。"""

import asyncio
import json
from datetime import date

import pytest

from app.graph.candidates import (
    AMAP_HOT_KEYWORDS,
    PICK_TAG,
    best_match,
    candidate_center,
    candidate_target,
    fetch_candidates,
    normalize_opening_hours,
    parse_picks,
    poi_cache_rows,
    provider_name_for_trip,
    to_agent_poi,
    within_radius,
)
from app.graph.models import POI, TripContext
from app.graph.nodes import priority
from app.llm.router import LLMResult, LLMUnavailable
from providers import ProviderError
from providers.models import POI as ProviderPOI


def ppoi(poi_id, category="attraction", rating=4.0, lat=30.66, lng=104.06, **kw):
    return ProviderPOI(
        provider="amap",
        poi_id=poi_id,
        name=poi_id,
        category=category,
        lat=lat,
        lng=lng,
        rating=rating,
        **kw,
    )


class FakeProvider:
    def __init__(self, by_keyword, fail_keywords=()):
        self.by_keyword = by_keyword
        self.fail_keywords = set(fail_keywords)
        self.calls = []

    async def search(self, city, category, keyword, limit):
        self.calls.append((city, category, keyword, limit))
        if keyword in self.fail_keywords:
            raise ProviderError("PROVIDER_TIMEOUT", "boom", retriable=True)
        return list(self.by_keyword.get(keyword, []))[:limit]


def ctx(**kw):
    base = {
        "trip_id": None,
        "city": "成都",
        "start_date": date(2026, 10, 5),
        "days": 3,
        "pace": "balanced",
    }
    return TripContext(**{**base, **kw})


def run(coro):
    return asyncio.run(coro)


def test_dedupes_and_merges_interest_tags():
    museum = ppoi("museum", rating=4.6)
    provider = FakeProvider(
        {
            "热门景点": [ppoi("park-a"), museum],  # 通用搜索也搜到了博物馆
            "博物馆": [museum, ppoi("museum-2")],
            "公园": [ppoi("park-a")],
        }
    )
    out, _ = run(fetch_candidates(provider, "amap", ctx(interests=["history", "nature"])))
    by_id = {p.poi_id: p for p in out}
    assert sorted(by_id) == ["museum", "museum-2", "park-a"]
    assert by_id["museum"].tags == ["history"]
    assert by_id["park-a"].tags == ["nature"]


def test_keyword_searches_use_language_of_provider_and_no_category_filter():
    provider = FakeProvider({})
    run(fetch_candidates(provider, "google", ctx(city="东京", interests=["history", "shopping"])))
    # Google 用英文城市名（「tourist attraction in 东京」只搜到 1 个结果）
    assert ("Tokyo", "attraction", None, 20) in provider.calls
    assert ("Tokyo", "any", "museum", 10) in provider.calls  # 英文关键词、不按 attraction 过滤
    assert ("Tokyo", "shopping", None, 10) in provider.calls  # shopping 直接按分类搜


def test_drops_restaurants_and_hotels():
    provider = FakeProvider(
        {"热门景点": [ppoi("sight"), ppoi("noodle", "restaurant"), ppoi("inn", "hotel")]}
    )
    out, _ = run(fetch_candidates(provider, "amap", ctx()))
    assert [p.poi_id for p in out] == ["sight"]


def test_caps_at_three_times_slots_and_ranks_interest_matches_first():
    plain = [ppoi(f"p{i}", rating=4.5) for i in range(40)]
    matched = ppoi("m", rating=4.0)  # 评分低，但兴趣匹配 ×1.2 = 4.8
    provider = FakeProvider({"热门景点": plain, "博物馆": [matched]})
    c = ctx(days=2, pace="chill", interests=["history"])
    out, _ = run(fetch_candidates(provider, "amap", c))
    assert len(out) == candidate_target(c) == 12
    assert out[0].poi_id == "m"


def test_partial_failure_is_ok_total_failure_raises():
    provider = FakeProvider({"热门景点": [ppoi("a")]}, fail_keywords={"博物馆"})
    out, _ = run(fetch_candidates(provider, "amap", ctx(interests=["history"])))
    assert [p.poi_id for p in out] == ["a"]

    dead = FakeProvider({}, fail_keywords={*AMAP_HOT_KEYWORDS, "博物馆"})
    with pytest.raises(ProviderError):
        run(fetch_candidates(dead, "amap", ctx(interests=["history"])))


def test_amap_text_opening_hours_are_parsed_or_unknown_never_closed():
    # 12-15 起：高德的文本营业时间解析成按星期几的结构（见 hours.py）；认不出的当未知，不能当闭馆
    hours = normalize_opening_hours({"text": "周二至周日 09:00-17:00，周一闭馆"})
    assert hours["mon"] == [] and hours["tue"] == [["09:00", "17:00"]]
    weekly = {"mon": [["09:00", "17:00"]]}
    assert normalize_opening_hours(weekly) == weekly
    assert normalize_opening_hours({"text": "暂无"}) is None
    p = to_agent_poi(ppoi("x", opening_hours={"text": "全天"}), [])
    assert p.windows_on(date(2026, 10, 5)) != []  # 不是闭馆
    q = to_agent_poi(ppoi("y", opening_hours={"text": "看情况"}), [])
    assert q.windows_on(date(2026, 10, 5)) != []  # 认不出：走默认窗口


def test_provider_choice_matches_ios_photo_logic():
    assert provider_name_for_trip({"market": "domestic"}) == "amap"
    assert provider_name_for_trip({"market": "overseas", "destination_country": "JP"}) == "google"
    assert provider_name_for_trip({"destination_country": "JP"}) == "google"
    assert provider_name_for_trip({}) == "amap"


def test_center_uses_median_and_radius_filter():
    near = [to_agent_poi(ppoi(f"n{i}", lat=30.66 + i * 0.001), []) for i in range(5)]
    far = to_agent_poi(ppoi("qingchengshan", lat=30.90, lng=103.57), [])  # 约 55 km
    center = candidate_center(near + [far], top_n=6)
    assert abs(center[0] - 30.6625) < 0.01  # 中位数，不被远郊拉偏
    kept = within_radius(near + [far], center)
    assert "qingchengshan" not in {p.poi_id for p in kept}
    assert len(kept) == 5


def test_tags_drive_priority():
    tagged = POI.from_dict({**ppoi("a").model_dump(), "tags": ["history"]})
    untagged = POI.from_dict(ppoi("b").model_dump())
    assert untagged.tags == []
    assert priority(tagged, ["history"]) > priority(untagged, ["history"])


def test_poi_cache_rows_keep_provider_shape():
    p = to_agent_poi(ppoi("x", raw={"photos": [{"url": "http://img"}]}), ["history"])
    (row,) = poi_cache_rows([p], "成都", "2099-01-01T00:00:00+00:00")
    assert row["category"] is None
    assert "tags" not in row["payload"]
    ProviderPOI.model_validate(row["payload"])  # B 那边能直接读回来


class FakeLLM:
    def __init__(self, reply=None, fail=False):
        self.reply, self.fail, self.messages = reply, fail, None

    async def complete_with_meta(self, messages, **kw):
        self.messages = messages
        if self.fail:
            raise LLMUnavailable("all tiers down")
        return LLMResult(
            text=json.dumps(self.reply, ensure_ascii=False),
            tier="primary",
            provider="hunyuan",
            model_requested="hy3",
            model_returned="hy3",
            latency_ms=1,
        )


def test_llm_picks_are_verified_by_provider_and_outrank_filler():
    provider = FakeProvider(
        {
            "宽窄巷子": [
                ppoi("kz-park", rating=4.9).model_copy(update={"name": "宽窄巷子停车场"}),
                ppoi("kz", rating=4.5).model_copy(update={"name": "宽窄巷子"}),
            ],
            "武侯祠": [ppoi("wuhou", rating=4.6)],
            "编造的景点": [],  # 地图搜不到 → 丢掉
            "热门景点": [ppoi(f"community-park-{i}", rating=4.8) for i in range(30)],
        }
    )
    llm = FakeLLM(
        {
            "city_query": "成都",
            "attractions": [
                {"name": "宽窄巷子", "tags": ["history", "bogus"]},
                {"name": "武侯祠", "tags": ["history"]},
                {"name": "编造的景点", "tags": []},
            ],
        }
    )
    c = ctx(days=1, pace="chill", interests=["history"])  # 2 个坑位，LLM 核实了 2 个，不需要补位
    out, meta = run(fetch_candidates(provider, "amap", c, llm))
    assert [p.poi_id for p in out] == ["wuhou", "kz"]  # 停车场被挡掉，编造的丢掉
    assert out[1].tags == ["history", PICK_TAG]  # 不在词表里的 tag 被丢掉
    assert meta["picks"]["proposed"] == 3 and meta["picks"]["resolved"] == 2
    assert "filler" not in meta
    assert not any(call[2] in AMAP_HOT_KEYWORDS for call in provider.calls)  # 没跑补位的通用搜索


def test_llm_hours_become_visit_duration_and_are_clamped():
    """11-16：所有景点都按 90 分钟算，大雁塔和一条小街一样长。v2 让 LLM 给 hours。"""
    provider = FakeProvider(
        {
            "陕西历史博物馆": [ppoi("museum")],
            "钟楼": [ppoi("bell")],
            "大唐不夜城": [ppoi("night")],
            "回民街": [ppoi("street")],
        }
    )
    llm = FakeLLM(
        {
            "city_query": "西安",
            "attractions": [
                {"name": "陕西历史博物馆", "tags": [], "hours": 3},
                {"name": "钟楼", "tags": [], "hours": 0.4},  # 太短 → 30 分钟
                {"name": "大唐不夜城", "tags": [], "hours": 12},  # 离谱 → 4 小时
                {"name": "回民街", "tags": [], "hours": "两小时"},  # 不是数字 → 默认 90
            ],
        }
    )
    out, meta = run(fetch_candidates(provider, "amap", ctx(days=2), llm))
    minutes = {p.poi_id: p.duration_min for p in out}
    assert minutes == {"museum": 180, "bell": 30, "night": 240, "street": 90}
    assert meta["picks"]["with_hours"] == 3


def test_parse_picks_rejects_bool_hours():
    _, picks = parse_picks(json.dumps({"attractions": [{"name": "a", "hours": True}]}))
    assert picks[0].minutes is None


def test_filler_tops_up_but_recommended_still_ranks_first():
    provider = FakeProvider(
        {
            "武侯祠": [ppoi("wuhou", rating=4.2)],
            "热门景点": [ppoi(f"community-park-{i}", rating=4.8) for i in range(30)],
        }
    )
    llm = FakeLLM({"attractions": [{"name": "武侯祠", "tags": []}]})
    out, meta = run(fetch_candidates(provider, "amap", ctx(), llm))
    assert out[0].poi_id == "wuhou"  # 4.2 × 1.25 = 5.25 > 4.8
    assert meta["filler"] > 0


def test_llm_down_falls_back_to_provider_search():
    provider = FakeProvider({"热门景点": [ppoi("a")]})
    out, meta = run(fetch_candidates(provider, "amap", ctx(), FakeLLM(fail=True)))
    # 断掉 LLM 时高德用热门关键词补位，不用不带关键词的通用搜索（那样全是小广场）
    assert {c[2] for c in provider.calls if c[1] == "attraction"} == set(AMAP_HOT_KEYWORDS)
    assert [p.poi_id for p in out] == ["a"]
    assert meta["picks"]["error"] == "llm_unavailable"


def test_google_uses_city_query_from_llm():
    provider = FakeProvider({})
    llm = FakeLLM({"city_query": "Tokyo", "attractions": [{"name": "Senso-ji", "tags": []}]})
    run(fetch_candidates(provider, "google", ctx(city="东京"), llm))
    assert ("Tokyo", "any", "Senso-ji", 5) in provider.calls
    assert ("Tokyo", "attraction", None, 20) in provider.calls  # 补位也用英文城市名
    payload = json.loads(llm.messages[1]["content"])
    assert payload["language"] == "en" and payload["city"] == "东京"


def test_best_match_prefers_name_match_and_skips_blocklist():
    results = [
        ppoi("closed", rating=5.0).model_copy(update={"name": "某博物馆(不对外开放)"}),
        ppoi("other").model_copy(update={"name": "别的地方"}),
        ppoi("hit").model_copy(update={"name": "四川博物院"}),
    ]
    assert best_match("四川博物院", results).poi_id == "hit"
    assert best_match("找不到", results).poi_id == "other"
    assert best_match("x", [results[0]]) is None
    station = ppoi("metro").model_copy(update={"name": "金沙博物馆站"})
    assert best_match("金沙遗址博物馆", [station]) is None  # 真实数据里匹配到过地铁站


def test_llm_asked_for_twice_the_slots():
    llm = FakeLLM({"attractions": []})
    run(fetch_candidates(FakeProvider({}), "amap", ctx(days=3, pace="balanced"), llm))
    assert json.loads(llm.messages[1]["content"])["count"] == 18  # 3 天 × 3 个 × 2


# ---- 选了「购物」：LLM 推荐里没有商场时单独搜一次（第二批任务 3，配合 #99） --------------


def _picks(names, tags=()):
    return FakeLLM({"attractions": [{"name": n, "tags": list(tags)} for n in names]})


def test_shopping_search_when_llm_recommends_no_mall():
    names = [f"景点{i}" for i in range(4)]
    provider = FakeProvider(
        {
            **{n: [ppoi(n)] for n in names},
            "购物中心": [ppoi("mall", category="shopping", rating=4.4)],
            None: [ppoi("seven-eleven", category="shopping")],  # 不带关键词会搜到便利店
        }
    )
    c = ctx(days=1, pace="chill", interests=["shopping"])  # 2 个坑位，LLM 核实了 4 个
    out, meta = run(fetch_candidates(provider, "amap", c, _picks(names)))
    assert ("成都", "shopping", "购物中心", 10) in provider.calls
    assert "mall" in [p.poi_id for p in out] and "seven-eleven" not in [p.poi_id for p in out]
    assert meta["shopping_search"] == 1
    assert "filler" not in meta


def test_no_extra_search_when_llm_already_has_shopping():
    names = ["太古里", "景点1", "景点2"]
    provider = FakeProvider({n: [ppoi(n)] for n in names})
    llm = FakeLLM(
        {
            "attractions": [
                {"name": "太古里", "tags": ["shopping"]},  # 高德把商圈判成景点，靠 LLM 的 tag 认
                {"name": "景点1", "tags": []},
                {"name": "景点2", "tags": []},
            ]
        }
    )
    c = ctx(days=1, pace="chill", interests=["shopping"])
    _, meta = run(fetch_candidates(provider, "amap", c, llm))
    assert not any(call[1] == "shopping" for call in provider.calls)
    assert "shopping_search" not in meta


def test_no_shopping_search_without_shopping_interest():
    names = [f"景点{i}" for i in range(4)]
    provider = FakeProvider({n: [ppoi(n)] for n in names})
    c = ctx(days=1, pace="chill", interests=["history"])
    run(fetch_candidates(provider, "amap", c, _picks(names)))
    assert not any(call[1] == "shopping" for call in provider.calls)


def test_amap_filler_searches_malls_not_any_shop():
    provider = FakeProvider({})
    run(fetch_candidates(provider, "amap", ctx(interests=["shopping"]), FakeLLM(fail=True)))
    assert ("成都", "shopping", "购物中心", 10) in provider.calls
    assert not any(call[1] == "shopping" and call[2] is None for call in provider.calls)


def test_special_interests_are_searched_even_with_enough_regular_results():
    provider = FakeProvider({
        '热门景点': [ppoi(f'p{i}') for i in range(10)],
        '酒吧': [ppoi('bar-one', 'restaurant')],
        '海滩 日出': [ppoi('beach')],
    })
    out, _ = run(fetch_candidates(provider, 'amap', ctx(days=1, interests=['bar', 'sunrise_beach'])))
    by_id = {p.poi_id: p for p in out}
    assert 'bar' in by_id['bar-one'].tags
    assert 'sunrise_beach' in by_id['beach'].tags
