"""format_output：LLM 结果校验 + 模板兜底（降级路径）。"""

import asyncio
import json
from datetime import date

from app.graph.format_output import format_output
from app.graph.models import load_fixture
from app.graph.pipeline import chengdu_demo_ctx, plan_itinerary
from app.llm.router import LLMResult, LLMUnavailable


class FakeLLM:
    def __init__(self, reasons=None, fail=False):
        self.reasons, self.fail = reasons, fail

    async def complete_with_meta(self, messages, **kw):
        if self.fail:
            raise LLMUnavailable("all down")
        return LLMResult(
            text=json.dumps({"reasons": self.reasons}, ensure_ascii=False),
            tier="primary",
            provider="fake",
            model_requested="fake",
            model_returned="fake",
            latency_ms=1,
        )


def _plan():
    pois, _ = load_fixture("chengdu")
    return plan_itinerary(chengdu_demo_ctx(date(2026, 10, 5)), pois)


def test_llm_reasons_used_and_overlong_ones_replaced():
    plan = _plan()
    n = sum(len(d.items) for d in plan.days)
    reasons = {str(i): "路线顺路，适合上午慢慢逛" for i in range(1, n + 1)}
    reasons["1"] = (
        "这是一条明显超过三十个字的推荐理由，模型没有遵守字数限制所以应该被模板替换掉才对"
    )
    plan = asyncio.run(format_output(plan, FakeLLM(reasons)))

    items = [it for d in plan.days for it in d.items]
    assert items[0].reason_source == "template"
    assert all(it.reason_source == "llm" for it in items[1:])
    assert all(len(it.reason) <= 30 for it in items)
    assert plan.meta["reasons"] == {"llm": 8, "template": 1, "llm_over_limit": 1}


def test_all_llm_down_still_produces_itinerary():
    plan = asyncio.run(format_output(_plan(), FakeLLM(fail=True)))
    items = [it for d in plan.days for it in d.items]
    assert len(items) == 9
    assert all(it.reason_source == "template" for it in items)
    assert plan.meta["llm"]["tier"] is None
