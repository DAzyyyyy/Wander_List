"""Task 2.7 parse_intent：LLM 输出校验 + 重试 + 规则兜底 + 叠加到 profile。"""

import asyncio
import json

import pytest

from app.graph.intent import (
    Intent,
    apply_to_profile,
    drop_avoided,
    parse_intent,
    parse_rules,
)
from app.llm.router import LLMResult, LLMUnavailable


class ScriptedLLM:
    """按顺序返回预设的回复；"DOWN" 表示这次调用三家都挂了。"""

    def __init__(self, *replies):
        self.replies, self.calls = list(replies), 0

    async def complete_with_meta(self, messages, **kw):
        self.calls += 1
        reply = self.replies.pop(0)
        if reply == "DOWN":
            raise LLMUnavailable("down")
        text = reply if isinstance(reply, str) else json.dumps(reply, ensure_ascii=False)
        return LLMResult(
            text=text,
            tier="primary",
            provider="fake",
            model_requested="fake",
            model_returned="fake-m",
            latency_ms=1,
        )


def run(coro):
    return asyncio.run(coro)


@pytest.mark.parametrize(
    ("note", "expected"),
    [
        (
            "想多吃几顿火锅，不想爬山，带着老人",
            {"pace": "chill", "avoid_keywords": ["山"], "food_keywords": ["火锅"]},
        ),
        (
            "特种兵，想看展和夜景，烤鸭必须吃",
            {"pace": "packed", "add_interests": ["art", "nightlife"], "food_keywords": ["烤鸭"]},
        ),
        ("不想早起，想逛街", {"add_interests": ["shopping"], "daily_start": "10:00"}),
        ("别去寺庙，喜欢博物馆", {"add_interests": ["history"], "avoid_keywords": ["寺", "庙"]}),
        ("今天天气不错", {}),
    ],
)
def test_rules(note, expected):
    assert parse_rules(note).model_dump(exclude_defaults=True) == expected


def test_llm_result_is_validated_and_cleaned():
    llm = ScriptedLLM(
        {
            "pace": "chill",
            "add_interests": ["history", "skydiving"],  # 词表外的丢掉
            "daily_start": None,
            "daily_end": None,
            "avoid_keywords": ["山", "x"],  # 单字只放行山 / 寺 / 庙
            "food_keywords": ["火锅"],
        }
    )
    intent, meta = run(parse_intent(llm, "带老人，想看历史，不爬山，吃火锅"))
    assert intent == Intent(
        pace="chill", add_interests=["history"], avoid_keywords=["山"], food_keywords=["火锅"]
    )
    assert meta["source"] == "llm" and meta["model"] == "fake-m" and llm.calls == 1


def test_invalid_output_is_retried_once():
    good = {"pace": "packed"}
    llm = ScriptedLLM({"pace": "very fast"}, good)  # 第一次枚举外
    intent, meta = run(parse_intent(llm, "特种兵"))
    assert intent.pace == "packed" and meta["source"] == "llm" and llm.calls == 2


def test_two_invalid_outputs_fall_back_to_rules():
    llm = ScriptedLLM("not json", {"daily_start": "25:99"})
    intent, meta = run(parse_intent(llm, "带着老人"))
    assert intent.pace == "chill" and meta["source"] == "rules" and llm.calls == 2


def test_llm_down_falls_back_to_rules_without_retry():
    llm = ScriptedLLM("DOWN")
    intent, meta = run(parse_intent(llm, "不想早起"))
    assert intent.daily_start == "10:00"
    assert meta == {**meta, "source": "rules", "error": "llm_unavailable"} and llm.calls == 1


def test_empty_note_skips_everything():
    llm = ScriptedLLM()
    assert run(parse_intent(llm, "   ")) == (Intent(), {"source": "none"})
    assert llm.calls == 0


def test_apply_to_profile_merges_without_mutating():
    profile = {"pace": "balanced", "interests": ["food"], "daily_start": "09:00:00"}
    out = apply_to_profile(
        profile, Intent(pace="chill", add_interests=["food", "history"], daily_start="10:00")
    )
    assert out == {"pace": "chill", "interests": ["food", "history"], "daily_start": "10:00"}
    assert profile["pace"] == "balanced"  # 原 profile 不变
    assert apply_to_profile(None, Intent()) == {}


class P:
    def __init__(self, name):
        self.name = name


def test_drop_avoided_keeps_enough_to_fill_the_trip():
    pois = [P("青城山"), P("峨眉山"), P("宽窄巷子"), P("武侯祠")]
    intent = Intent(avoid_keywords=["山"])
    kept, n = drop_avoided(pois, intent, keep_at_least=2)
    assert [p.name for p in kept] == ["宽窄巷子", "武侯祠"] and n == 2
    kept, n = drop_avoided(pois, intent, keep_at_least=3)  # 去完不够排满：不去
    assert kept == pois and n == 0
