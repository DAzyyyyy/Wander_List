"""Task 1.9：三层降级逻辑（全部用 MockTransport，不打真实网络）。"""

import asyncio
import json

import httpx
import pytest

from app.llm.router import LLMRouter, LLMUnavailable, Tier


def _tiers(keys=("k1", "k2", "k3")):
    return [
        Tier("primary", "hunyuan", "https://hy.test/v1", "hy-model", keys[0]),
        Tier("fallback", "qwen", "https://qw.test/v1", "qwen-plus", keys[1]),
        Tier("backup", "deepseek", "https://ds.test/v1", "deepseek-chat", keys[2]),
    ]


def _ok(text, model="served-model"):
    return httpx.Response(
        200,
        json={
            "model": model,
            "choices": [{"message": {"role": "assistant", "content": text}}],
            "usage": {"total_tokens": 10},
        },
    )


def _router(handler, tiers=None):
    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return LLMRouter(tiers or _tiers(), client=client)


def _run(router):
    return asyncio.run(router.complete_with_meta([{"role": "user", "content": "hi"}]))


def test_primary_success():
    res = _run(_router(lambda req: _ok("from primary", "hy-served")))
    assert res.tier == "primary"
    assert res.text == "from primary"
    assert res.model_returned == "hy-served"
    assert res.failed_tiers == []


def test_primary_timeout_falls_back():
    def handler(req):
        if req.url.host == "hy.test":
            raise httpx.ReadTimeout("slow", request=req)
        return _ok("from qwen")

    res = _run(_router(handler))
    assert res.tier == "fallback"
    assert res.failed_tiers == ["primary:timeout"]


def test_http_error_and_empty_content_fall_through_to_backup():
    def handler(req):
        if req.url.host == "hy.test":
            return httpx.Response(500, json={"error": "boom"})
        if req.url.host == "qw.test":
            return _ok("")  # 推理模型 token 不够时 content 为空
        return _ok("from deepseek")

    res = _run(_router(handler))
    assert res.tier == "backup"
    assert res.failed_tiers == ["primary:status_500", "fallback:empty_content"]


def test_missing_key_skips_tier():
    res = _run(_router(lambda req: _ok("ok"), tiers=_tiers(keys=(None, "k2", "k3"))))
    assert res.tier == "fallback"
    assert res.failed_tiers == ["primary:no_key"]


def test_all_tiers_fail_raises():
    with pytest.raises(LLMUnavailable):
        _run(_router(lambda req: httpx.Response(503)))


def test_json_mode_sets_response_format():
    seen = {}

    def handler(req):
        seen.update(json.loads(req.content))
        return _ok('{"a": 1}')

    router = _router(handler)
    asyncio.run(router.complete([{"role": "user", "content": "x"}], json_mode=True))
    assert seen["response_format"] == {"type": "json_object"}
    assert seen["model"] == "hy-model"
