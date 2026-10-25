"""Task 3.2 booking_flags：LLM 输出解析、缓存优先、写回 poi_cache、key 去换行。"""

import asyncio
import json

import httpx

from app.db import SupabaseConfig, SupabaseRepo
from app.graph import booking_flags as bf
from app.graph.candidates import build_raw_provider
from app.llm.router import LLMResult, LLMUnavailable
from providers.models import POI


def poi(poi_id, name=None):
    return POI(
        provider="amap", poi_id=poi_id, name=name or poi_id, category="attraction", lat=1, lng=2
    )


class TextLLM:
    def __init__(self, text=None, fail=False):
        self.text, self.fail, self.calls = text, fail, 0

    async def complete_with_meta(self, messages, **kw):
        self.calls += 1
        if self.fail:
            raise LLMUnavailable("down")
        return LLMResult(
            text=self.text,
            tier="primary",
            provider="fake",
            model_requested="fake",
            model_returned="fake-m",
            latency_ms=3,
        )


def test_parse_only_trusts_real_booleans():
    text = json.dumps(
        {
            "flags": {
                "1": {"ticket": True, "reserve": False},
                "2": {"ticket": "true", "reserve": True},  # 字符串 "true" 当作不确定
                "3": "yes",  # 格式不对，丢掉
            }
        }
    )
    pois = [poi("a"), poi("b"), poi("c")]
    out, meta = asyncio.run(bf.infer_flags(TextLLM(text), pois, "成都"))
    assert out == {"a": (True, False), "b": (False, True)}
    assert meta["asked"] == 3 and meta["answered"] == 2 and meta["model"] == "fake-m"


def test_code_fence_and_bad_json_and_llm_down():
    fenced = '```json\n{"flags": {"1": {"ticket": true, "reserve": true}}}\n```'
    assert asyncio.run(bf.infer_flags(TextLLM(fenced), [poi("a")], "x"))[0] == {"a": (True, True)}
    assert asyncio.run(bf.infer_flags(TextLLM("not json"), [poi("a")], "x"))[0] == {}
    out, meta = asyncio.run(bf.infer_flags(TextLLM(fail=True), [poi("a")], "x"))
    assert out == {} and meta["error"] == "llm_unavailable"
    assert asyncio.run(bf.infer_flags(None, [poi("a")], "x"))[0] == {}


class CacheRepo:
    def __init__(self, payloads):
        self.payloads, self.patched, self.inserted = payloads, {}, []

    async def get_cached_payloads(self, provider, ids):
        return {i: self.payloads[i] for i in ids if i in self.payloads}

    async def update_cached_payload(self, provider, poi_id, payload):
        self.patched[poi_id] = payload

    async def cache_pois(self, rows):
        self.inserted.extend(rows)


def test_resolve_uses_cache_first_then_persists_new_judgements():
    repo = CacheRepo(
        {
            "known": {"needs_ticket": True, "needs_reservation": False, bf.FLAGS_KEY: {}},
            "seen-not-judged": {"name": "x", "raw": {"photos": [1]}},  # 在缓存里，但没判断过
        }
    )
    llm = TextLLM(json.dumps({"flags": {"1": {"ticket": False, "reserve": True}, "2": {}}}))
    pois = [poi("known"), poi("seen-not-judged"), poi("new")]
    meta = asyncio.run(bf.resolve_flags(repo, llm, pois, "成都"))
    assert [(p.needs_ticket, p.needs_reservation) for p in pois] == [
        (True, False),
        (False, True),
        (False, False),
    ]
    assert meta["cached"] == 1 and meta["asked"] == 2
    assert "pending" not in bf.public_meta(meta)

    asyncio.run(bf.persist_flags(repo, meta, "成都", "2099-01-01T00:00:00+00:00"))
    # 已有的行改 payload（保留原来的 raw），新的插入；都带标记
    assert repo.patched["seen-not-judged"]["raw"] == {"photos": [1]}
    assert repo.patched["seen-not-judged"]["needs_reservation"] is True
    assert repo.patched["seen-not-judged"][bf.FLAGS_KEY]["model"] == "fake-m"
    assert [r["poi_id"] for r in repo.inserted] == ["new"]
    assert repo.inserted[0]["payload"][bf.FLAGS_KEY] and repo.inserted[0]["category"] is None


def test_cache_read_failure_still_asks_llm():
    class Broken(CacheRepo):
        async def get_cached_payloads(self, provider, ids):
            raise httpx.ConnectError("down")

    llm = TextLLM(json.dumps({"flags": {"1": {"ticket": True, "reserve": False}}}))
    p = poi("a")
    asyncio.run(bf.resolve_flags(Broken({}), llm, [p], "x"))
    assert p.needs_ticket is True


def test_repo_cache_payload_queries():
    calls = []

    def handler(req):
        calls.append((req.method, req.url.path, dict(req.url.params), req.content))
        if req.method == "GET":
            return httpx.Response(200, json=[{"poi_id": "B001", "payload": {"a": 1}}])
        return httpx.Response(204)

    client = httpx.AsyncClient(
        base_url="https://x.supabase.co/rest/v1", transport=httpx.MockTransport(handler)
    )
    repo = SupabaseRepo(SupabaseConfig("https://x.supabase.co", "a", "s"), client=client)
    assert asyncio.run(repo.get_cached_payloads("amap", ["B001", "B002"])) == {"B001": {"a": 1}}
    assert calls[0][2]["poi_id"] == 'in.("B001","B002")'
    assert asyncio.run(repo.get_cached_payloads("amap", [])) == {}
    asyncio.run(repo.update_cached_payload("google", "ChIJ-x", {"b": 2}))
    method, path, params, body = calls[1]
    assert (method, path) == ("PATCH", "/rest/v1/poi_cache")
    assert params == {"provider": "eq.google", "poi_id": "eq.ChIJ-x"}
    assert json.loads(body) == {"payload": {"b": 2}}
    assert len(calls) == 2


def test_provider_key_is_stripped(monkeypatch):
    """Secret Manager 里的 key 带过换行，放进请求头会被 httpx 拒绝（10-24 线上事故）。"""
    monkeypatch.setenv("GOOGLE_PLACES_KEY", "AIzaFAKE\n")
    assert build_raw_provider("google")._api_key == "AIzaFAKE"
