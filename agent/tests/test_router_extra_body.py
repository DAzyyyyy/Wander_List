"""混元请求必须带 thinking=disabled；千问 / DeepSeek 不能带（它们的直连接口不认）。"""

import asyncio
import json

import httpx

from app.llm.router import LLMRouter, Tier, tiers_from_env


def _capture_router(tiers: list[Tier]) -> tuple[LLMRouter, list[dict]]:
    seen: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(json.loads(request.content))
        return httpx.Response(
            200,
            json={"model": "m", "choices": [{"message": {"content": "ok"}}], "usage": {}},
        )

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return LLMRouter(tiers, client=client), seen


def test_default_tiers_only_hunyuan_disables_thinking(monkeypatch):
    monkeypatch.delenv("HUNYUAN_MODEL", raising=False)
    tiers = {t.provider: t for t in tiers_from_env()}
    assert tiers["hunyuan"].model == "hy3"
    assert tiers["hunyuan"].extra_body == {"thinking": {"type": "disabled"}}
    assert tiers["qwen"].extra_body == {}
    assert tiers["deepseek"].extra_body == {}


def test_extra_body_is_sent_and_cannot_override_model():
    tier = Tier(
        name="primary",
        provider="hunyuan",
        base_url="https://example.test/v1",
        model="hy3",
        api_key="k",
        extra_body={"thinking": {"type": "disabled"}, "model": "evil"},
    )
    router, seen = _capture_router([tier])
    asyncio.run(router.complete([{"role": "user", "content": "hi"}]))
    assert seen[0]["thinking"] == {"type": "disabled"}
    assert seen[0]["model"] == "hy3"


def test_tier_without_extra_body_sends_no_thinking_field():
    tier = Tier(
        name="fallback",
        provider="qwen",
        base_url="https://example.test/v1",
        model="qwen-plus",
        api_key="k",
    )
    router, seen = _capture_router([tier])
    asyncio.run(router.complete([{"role": "user", "content": "hi"}]))
    assert "thinking" not in seen[0]
