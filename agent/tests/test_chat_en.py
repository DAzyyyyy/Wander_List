"""AI 对话的英文回复：系统写的中文提示语都要有英文，不能把中文塞进英文回复，也不能把失败原因省掉。"""

from __future__ import annotations

import ast
import re
from pathlib import Path

import pytest

from app.api.chat import LOCKED_HINT, compose_reply
from app.api.chat_en import _GENERIC, en_message, en_title

APP = Path(__file__).resolve().parents[1] / "app"
CJK = re.compile(r"[一-鿿]")
# f-string 里的变量填成这些样例（地名、城市名本来就保持原样，检查时去掉）
NAMES = ("陈麻婆豆腐", "成都")


def _sample(expr: str) -> str:
    if "MEAL_TITLE" in expr:
        return "午餐"
    if expr == "when":
        return "午餐、晚餐"
    if "failed_days" in expr:
        return "1、3"
    if "e.message" in expr:
        return "这一天的时间排不开了"
    if "city" in expr:
        return "成都"
    if "name" in expr:
        return "陈麻婆豆腐"
    if "hhmm" in expr or "start" in expr:
        return "14:00"
    if "day" in expr:
        return "2"
    if "end" in expr:
        return "16:30"
    raise AssertionError(f"测试不认识 f-string 里的 {{{expr}}}，在 _sample 里加一个样例")


def _render(node: ast.expr) -> str | None:
    """字符串常量 / f-string → 填好样例的中文；变量（msg、e.message 这种转手的）返回 None。"""
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    if isinstance(node, ast.JoinedStr):
        parts = []
        for v in node.values:
            if isinstance(v, ast.Constant):
                parts.append(v.value)
            else:
                parts.append(_sample(ast.unparse(v.value)))
        return "".join(parts)
    return None


def _system_messages() -> list[str]:
    """chat.py / replan.py 里所有给用户看的提示语：_fail 的第 3 个参数、ReplanError 的第 3 个参数、
    result["message"] = ...。"""
    out = []
    for path in (APP / "api" / "chat.py", APP / "graph" / "replan.py"):
        for node in ast.walk(ast.parse(path.read_text())):
            target = None
            if isinstance(node, ast.Call):
                name = ast.unparse(node.func)
                if name in ("_fail", "ReplanError") and len(node.args) >= 3:
                    target = node.args[2]
            elif isinstance(node, ast.Assign) and ast.unparse(node.targets[0]).replace(
                "'", '"'
            ).endswith('["message"]'):
                target = node.value
            if target is not None and (text := _render(target)) and CJK.search(text):
                out.append(text)
    return sorted(set(out))


MESSAGES = _system_messages()


def test_found_the_messages():
    assert len(MESSAGES) >= 30  # 扫描本身要真的扫到东西


@pytest.mark.parametrize("text", [*MESSAGES, LOCKED_HINT])
def test_every_system_message_has_english(text):
    en = en_message(text)
    assert en != _GENERIC, f"「{text}」没有英文，在 chat_en._MESSAGES 里加一条"
    rest = en
    for name in NAMES:
        rest = rest.replace(name, "")
    assert not CJK.search(rest), en


def test_nested_messages_are_translated_too():
    en = en_message("「陈麻婆豆腐」排不进这一天（这一天排不下午餐，换一天试试）")
    assert (
        en
        == "“陈麻婆豆腐” doesn't fit into this day (lunch doesn't fit on this day; try another day)"
    )


def test_unknown_chinese_becomes_generic_not_mixed():
    assert en_message("一句以后才加的新提示") == _GENERIC
    assert en_message("already English") == "already English"


@pytest.mark.parametrize(
    ("zh", "en"),
    [
        ("第 3 天", "Day 3"),
        ("每天", "Every day"),
        ("第 2 天的晚餐", "dinner on day 2"),
        ("午餐 · 蟹园一品", "Lunch · 蟹园一品"),
        ("晚餐", "Dinner"),
        ("抵达上海", "Arrival in 上海"),
        ("离开上海", "Departure from 上海"),
        ("上海共青森林公园", "上海共青森林公园"),  # 地名不翻
    ],
)
def test_titles(zh, en):
    assert en_title(zh) == en


def test_english_reply_explains_failures_instead_of_dropping_them():
    results = [
        {"op": "add", "title": "第 1 天", "ok": True, "added": ["蟹园一品"], "dropped": ["豫园"]},
        {"op": "add", "title": "第 2 天", "ok": False, "message": "这一天排不下午餐，换一天试试"},
    ]
    failed = [r for r in results if not r["ok"]]
    reply = compose_reply("", results, failed, ["第 3 天的晚餐"], language="en")
    assert reply == (
        "Completed 1 change(s). Removed for timing: 豫园. Added: 蟹园一品."
        " Could not fit: dinner on day 3."
        " 1 change(s) could not be completed (Day 2: lunch doesn't fit on this day; try another day)."
    )


def test_english_reply_keeps_partial_success_notes():
    results = [
        {"op": "shift_all", "title": "每天", "ok": True, "message": "第 1、3 天有锁定的安排，没动"}
    ]
    reply = compose_reply("Moving every day an hour later.", results, [], [], language="en")
    assert reply.endswith("Day 1, 3 has locked items and was left unchanged.")


def test_chinese_reply_is_unchanged():
    results = [
        {"op": "add", "title": "第 2 天", "ok": False, "message": "这一天排不下午餐，换一天试试"}
    ]
    reply = compose_reply("", results, results, [], language="zh")
    assert reply == "这次没有修改行程。有 1 处没改成（第 2 天：这一天排不下午餐，换一天试试）"
