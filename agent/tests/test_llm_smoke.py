"""Task 1.9：三家真实模型各一个 smoke test。

需要真实 key，CI 里没有 key 会自动 skip。本地跑：
    cd agent && set -a && source .env && set +a && pytest tests/test_llm_smoke.py -v
"""

import asyncio
import os

import pytest

from app.llm.router import LLMRouter, tiers_from_env


def _single_tier(provider):
    tier = next(t for t in tiers_from_env() if t.provider == provider)
    return tier


@pytest.mark.parametrize(
    "provider,key_env",
    [
        ("hunyuan", "HUNYUAN_API_KEY"),
        ("qwen", "DASHSCOPE_API_KEY"),
        ("deepseek", "DEEPSEEK_API_KEY"),
    ],
)
def test_real_provider_smoke(provider, key_env):
    if not os.getenv(key_env):
        pytest.skip(f"{key_env} not set")
    router = LLMRouter([_single_tier(provider)], timeout_s=30)
    res = asyncio.run(
        router.complete_with_meta(
            [{"role": "user", "content": "用一句话介绍成都，不超过30字"}],
            max_tokens=1024,
        )
    )
    assert res.text
    print(
        f"\n{provider}: model_returned={res.model_returned} "
        f"latency={res.latency_ms}ms usage={res.usage}"
    )
