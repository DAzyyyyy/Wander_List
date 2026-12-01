"""AI 对话的英文回复（language="en"）：把执行结果里的中文提示语换成英文。

提示语在 replan.py / chat.py 里都是中文写死的（中文回复直接用）；英文回复在这里按模板翻，
不多调一次大模型。12-01 真机：英文界面里失败原因整个被省掉（只说「N change(s) could not be
completed」），部分成功的说明、天数标签也没有。

地名不翻：高德没有英文名（provider 的 name_en 都是 None），原名给司机看反而方便。
加新的中文提示语时，在 _MESSAGES 里加一条对应的英文（tests/test_chat_en.py 会检查）。
"""

from __future__ import annotations

import re
from collections.abc import Callable

_CJK = re.compile(r"[\u4e00-\u9fff]")
_MEALS = {
    "早餐": "breakfast",
    "午餐": "lunch",
    "晚餐": "dinner",
    "用餐": "meal",
    "饭点": "mealtimes",
}
_GENERIC = "this change couldn't be applied"


def _meals_en(text: str) -> str:
    """「午餐、晚餐」→「lunch or dinner」。"""
    parts = [_MEALS.get(p, p) for p in text.split("、")]
    return " or ".join(parts)


def _days_en(text: str) -> str:
    """「1、3」→「1, 3」。"""
    return ", ".join(text.split("、"))


# (中文提示语的整句模板, 英文)。英文可以是函数（拿到 match，里面嵌套的提示语再翻一次）
_MESSAGES: list[tuple[str, str | Callable[[re.Match], str]]] = [
    # replan.py
    (
        r"这家店(.+)时段不营业，换一家或换一天",
        lambda m: (
            f"this restaurant isn't open at {_meals_en(m[1])}; try another one or another day"
        ),
    ),
    (
        r"这一天排不下(早餐|午餐|晚餐)，换一天试试",
        lambda m: f"{_MEALS[m[1]]} doesn't fit on this day; try another day",
    ),
    (
        r"这一天 (\d\d:\d\d) 才开始，已经过了午饭时间，可以加晚饭",
        r"this day only starts at \1, past lunchtime; you can add dinner instead",
    ),
    (r"(\d\d:\d\d) 超出了每天的出行时间", r"\1 is outside your daily travel hours"),
    (r"(\d\d:\d\d) 不在这个景点的开放时间内", r"\1 is outside this place's opening hours"),
    (r"附近没有这个时段营业的餐厅", "no nearby restaurant is open at that time"),
    (r"附近没有能排进这个时段的同类景点", "no similar place nearby fits that time slot"),
    (
        r"锁定的安排和这个时间冲突，先解锁再改",
        "a locked item conflicts with this time; unlock it first",
    ),
    (r"这一天附近没有还能排进去的景点了", "no more nearby places fit into this day"),
    (r"这一天的时间排不开了", "this day's schedule is already full"),
    (r"这一天排不下了，换一天试试", "it doesn't fit on this day; try another day"),
    (
        r"改到这个时间后，前后的景点赶不上了",
        "at that time, the stops before and after can't be reached",
    ),
    (r"删掉之后这一天的时间排不开了", "after removing it, this day no longer fits"),
    # chat.py
    (r"没找到要改的那一项", "couldn't find that item"),
    (r"已经被删掉了", "it was already removed"),
    (r"已锁定，先点卡片 ⋯ 解锁再改", "it's locked; tap ⋯ on the card to unlock it first"),
    (r"没找到这一天", "couldn't find that day"),
    (r"没说几点", "no time was given"),
    (r"(\S+)–(\S+) 太短了，排不了行程", r"\1–\2 is too short to plan a day"),
    (
        r"锁定的安排和新的时间冲突，先解锁再改",
        "a locked item conflicts with the new time; unlock it first",
    ),
    (
        r"用餐不能挪到别的天，可以在那天说「加晚饭」",
        "meals can't be moved to another day; on that day, ask to add dinner instead",
    ),
    (r"本来就在第 (\d+) 天", r"it's already on day \1"),
    (r"用餐不能和景点互换", "a meal can't be swapped with a sight"),
    (
        r"同一天里的先后顺序按路线自动排，不用互换",
        "the order within a day follows the route automatically; no need to swap",
    ),
    (r"挪过去排不下（(.+)）", lambda m: f"it doesn't fit after moving ({en_message(m[1])})"),
    (r"没说换成哪里", "no replacement place was named"),
    (r"没说加哪里", "no place was named to add"),
    (r"地图服务暂时不可用", "the map service is temporarily unavailable"),
    (r"在(.+?)没找到「(.+)」", r"couldn't find “\2” in \1"),
    (r"「(.+)」这个时段不营业", r"“\1” isn't open at that time"),
    (
        r"「(.+)」排不进这一天（(.+)）",
        lambda m: f"“{m[1]}” doesn't fit into this day ({en_message(m[2])})",
    ),
    (
        r"「(.+)」已经在第 (\d+) 天了，可以让我把它挪过来",
        r"“\1” is already on day \2; I can move it here",
    ),
    (r"附近没有合适的餐厅", "no suitable restaurant nearby"),
    (
        r"第 ([\d、]+) 天有锁定的安排，没动",
        lambda m: f"day {_days_en(m[1])} has locked items and was left unchanged",
    ),
]
_COMPILED = [(re.compile(p), en) for p, en in _MESSAGES]


def en_message(text: str | None) -> str:
    """一条中文提示语 → 英文。认不出来的中文不原样塞进英文回复，换成一句通用的。"""
    text = (text or "").strip().rstrip("。")
    if not text:
        return _GENERIC
    for pattern, en in _COMPILED:
        m = pattern.fullmatch(text)
        if m:
            return en(m) if callable(en) else m.expand(en)
    return _GENERIC if _CJK.search(text) else text


_TITLE_RULES: list[tuple[re.Pattern, str | Callable[[re.Match], str]]] = [
    (re.compile(r"第 (\d+) 天的(早餐|午餐|晚餐|用餐)"), lambda m: f"{_MEALS[m[2]]} on day {m[1]}"),
    (re.compile(r"第 (\d+) 天"), r"Day \1"),
    (re.compile(r"每天"), "Every day"),
    (re.compile(r"这一项"), "This item"),
    (
        re.compile(r"(早餐|午餐|晚餐|用餐)( · (.+))?"),
        lambda m: _MEALS[m[1]].capitalize() + (f" · {m[3]}" if m[3] else ""),
    ),
    (re.compile(r"抵达(.+)"), r"Arrival in \1"),
    (re.compile(r"离开(.+)"), r"Departure from \1"),
]


def en_title(text: str | None) -> str:
    """天数标签、用餐 / 抵达 / 离开卡的标题 → 英文；景点、餐厅的名字保持原样。"""
    text = text or ""
    for pattern, en in _TITLE_RULES:
        m = pattern.fullmatch(text)
        if m:
            return en(m) if callable(en) else m.expand(en)
    return text
