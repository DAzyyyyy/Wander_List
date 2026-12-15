"""高德营业时间文本 → 按星期几的结构化时段。

高德 place 接口只给一段文字（business.opentime_week），B 的 Provider 原样存成 {"text": "..."}；
之前 normalize_opening_hours 把它当「未知」，于是国内的「周一闭馆」、餐厅「11:00 才开门」从来没生效
（12-15：早饭配到烤鱼店、博物馆排在周一，都和这个有关）。

只认有把握的写法，认不出就返回 None（照旧当未知，用默认开放窗口），宁可不用也不能误判闭馆：
- 「10:00-22:00」「09:00～17:30」「10:00-14:00 17:00-21:00」→ 每天
- 「周一至周日 09:00-17:00」「周二至周日 9:00-17:00，周一闭馆」「周一至周五:10:00-22:00;周六,周日:09:30-22:00」
- 「每天」「每日」「全天开放」「24小时营业」「周末」「工作日」
- 跨午夜「18:00-次日02:00」「18:00-02:00」→ 记到 24:00
- 写了星期几但没提到的那几天 → 当天不开（「周二至周日 …」= 周一闭馆）
- 节假日后面的时段：给没写到的日子用（「周一至周五 … 节假日 …」的周末）；分季节的取并集
"""

from __future__ import annotations

import re

from app.graph.models import WEEKDAY_KEYS

_CN_DAY = {"一": 0, "二": 1, "三": 2, "四": 3, "五": 4, "六": 5, "日": 6, "天": 6, "七": 6}
_DASH = r"\s*[-~～—–－至到]\s*"
_WEEK = r"(?:周|星期|礼拜)"
_D = r"[一二三四五六日天七]"

# 顺序有讲究：closed 在 allday 前面，「全天闭馆」整个认成闭馆，不会先被「全天」吃掉
TOKEN = re.compile(
    "|".join(
        [
            rf"(?P<dayrange>{_WEEK}(?P<da>{_D}){_DASH}{_WEEK}?(?P<db>{_D}))",
            rf"(?P<day>{_WEEK}(?P<dd>{_D}))",
            r"(?P<every>每天|每日|天天|全年|全周)",
            r"(?P<weekend>周末|双休日)",
            r"(?P<workday>工作日)",
            r"(?P<holiday>节假日|法定假日|假期|节日)",
            r"(?P<closed>(?:全天)?(?:闭馆|休馆|休息|不营业|不开放|关闭|店休|歇业|公休))",
            r"(?P<allday>24\s*小时|全天开放|全天营业|全天)",
            (
                rf"(?P<time>(?P<h1>\d{{1,2}})[:：](?P<m1>\d{{2}}){_DASH}(?P<nxt>次日|凌晨)?\s*"
                rf"(?P<h2>\d{{1,2}})[:：](?P<m2>\d{{2}}))"
            ),
        ]
    )
)
ALL_DAYS = frozenset(range(7))


def _day_range(a: str, b: str) -> set[int]:
    i, j = _CN_DAY[a], _CN_DAY[b]
    return set(range(i, j + 1)) if i <= j else set(range(i, 7)) | set(range(j + 1))


def _hhmm(h: int, m: int) -> str:
    return f"{h:02d}:{m:02d}"


def parse_amap_hours(text: str | None) -> dict | None:
    """返回 {"mon": [["09:00","17:00"]], ..., "sun": []}；认不出返回 None。"""
    if not text or not text.strip():
        return None
    spans: dict[int, list[tuple[int, int]]] = {d: [] for d in range(7)}
    closed: set[int] = set()
    current: set[int] | None = None  # 后面的时段属于哪几天；None = 还没出现星期几
    holiday = False  # 当前这段是节假日专用的时段
    holiday_spans: list[tuple[int, int]] = []
    saw_day_spec = False
    prev_kind = ""
    for m in TOKEN.finditer(text):
        kind = m.lastgroup
        if kind in {"dayrange", "day", "every", "weekend", "workday"}:
            if kind == "dayrange":
                days = _day_range(m.group("da"), m.group("db"))
            elif kind == "day":
                days = {_CN_DAY[m.group("dd")]}
            elif kind == "every":
                days = set(ALL_DAYS)
            elif kind == "weekend":
                days = {5, 6}
            else:
                days = {0, 1, 2, 3, 4}
            # 「周六,周日:09:30-22:00」：连着出现的星期几合在一起
            current = (current | days) if prev_kind == "days" and current is not None else days
            holiday = False
            saw_day_spec = saw_day_spec or kind != "every"
            prev_kind = "days"
            continue
        if kind == "holiday":
            holiday = True
            prev_kind = "holiday"
            continue
        if kind == "closed":
            # 只认紧跟在星期几后面的（「周一闭馆」「周三店休」）；「17:00 闭馆」「节假日休息」不算
            if prev_kind == "days" and not holiday and current is not None:
                closed |= current
                current = None  # 「周三店休 11:00-21:00」：后面的时段是其他每天的
            prev_kind = "closed"
            continue
        days = current if current is not None else set(ALL_DAYS)
        if kind == "allday":
            rng = (0, 24 * 60)
        else:  # time
            h1, m1, h2, m2 = (int(m.group(k)) for k in ("h1", "m1", "h2", "m2"))
            nxt = m.group("nxt")
            if h1 > 24 or h2 > 24 or m1 > 59 or m2 > 59:
                return None
            s, e = h1 * 60 + m1, h2 * 60 + m2
            if nxt or e <= s:
                e = 24 * 60  # 跨午夜：排期只到当天，按 24:00 关门算
            rng = (s, min(e, 24 * 60))
        prev_kind = "time"
        if holiday:
            holiday_spans.append(rng)  # 「周一至周五 … 节假日 …」：没写到的周末按节假日时间
            continue
        for d in days:
            spans[d].append(rng)
    if not any(spans.values()):
        return None
    if holiday_spans:
        for d in range(7):
            if not spans[d] and d not in closed:
                spans[d] = list(holiday_spans)
    out: dict[str, list[list[str]]] = {}
    for d in range(7):
        if d in closed or (saw_day_spec and not spans[d]):
            out[WEEKDAY_KEYS[d]] = []
            continue
        if not spans[d]:
            out[WEEKDAY_KEYS[d]] = []
            continue
        merged: list[list[int]] = []
        for s, e in sorted(spans[d]):
            if merged and s <= merged[-1][1]:
                merged[-1][1] = max(merged[-1][1], e)
            else:
                merged.append([s, e])
        out[WEEKDAY_KEYS[d]] = [[_hhmm(s // 60, s % 60), _hhmm(e // 60, e % 60)] for s, e in merged]
    if not any(out.values()):
        return None  # 一周七天全关：多半是没认对，当未知
    return out
