"""每天从几点排到几点：整个行程一个默认值，个别天可以单独收窄。不插可见的卡片。

11-20 真机测试：「全部行程往晚移」只能对每天做一次 start_after，每天早上都多出一张「抵达北京」卡；
生成时从「还有什么想说的」解析出的 daily_start（想睡懒觉 → 10:00）也没存下来，replan 又排回 9 点。

存在 agent_runs.node_timings 里（不改表，不用等 migration）。replan 本来就从这里读生成时用的出发点
（node_timings.base），时间范围也跟着它走：
- node_timings.intent.daily_start / daily_end：生成时解析出的偏好（workflow 已经写进去了）
- node_timings.day_window = {"start": "10:00", "end": "20:00"}：对话里「全部往晚移」，覆盖上一条
- node_timings.day_windows = {"2": {"start": "15:00"}}：中间某天上午有事 / 晚上有事，只收窄

第一天几点到、最后一天几点走仍然是可见的「抵达 / 离开」卡（replan.day_ctx 读），那是真实的行程信息。
以后要换成正式的列（trips.daily_start 之类），只改这个文件。
"""

from __future__ import annotations

from dataclasses import replace

from app.graph.models import TripContext

WINDOW_KEY = "day_window"
DAY_WINDOWS_KEY = "day_windows"


def apply_windows(ctx: TripContext, node_timings: dict | None) -> TripContext:
    """把存下来的时间范围叠到 ctx 上（replan / 对话读行程时调用）。"""
    nt = node_timings or {}
    intent = nt.get("intent") or {}
    window = nt.get(WINDOW_KEY) or {}
    # 这次行程明确说过的开始 / 结束时间（对话里改的优先，其次是生成时备注里的）；没说过就保持默认
    start = window.get("start") or intent.get("daily_start")
    end = window.get("end") or intent.get("daily_end")
    per_day: dict[int, tuple[str | None, str | None]] = {}
    for key, w in (nt.get(DAY_WINDOWS_KEY) or {}).items():
        if isinstance(w, dict) and str(key).isdigit():
            per_day[int(key)] = (w.get("start"), w.get("end"))
    # 第一天几点到、最后一天几点走：生成时已经写成可见的「抵达 / 离开」卡，之后认卡片（day_ctx），
    # 不再叠 trips 的字段——不然对话里改了到达时间（卡片变了）也改不动
    return replace(
        ctx.with_trip_window(start, end), day_windows=per_day, arrive_at=None, leave_at=None
    )


def set_trip_window(nt: dict, start: str | None, end: str | None) -> dict:
    """整个行程每天的开始 / 结束时间。给了开始就清掉各天单独的开始（结束同理）：
    「全部往晚移」是对整个行程说的，之前每天各自的开始时间作废。"""
    out = dict(nt)
    window = dict(out.get(WINDOW_KEY) or {})
    per_day = {k: dict(v) for k, v in (out.get(DAY_WINDOWS_KEY) or {}).items()}
    for key, value in (("start", start), ("end", end)):
        if value:
            window[key] = value
            for w in per_day.values():
                w.pop(key, None)
    out[WINDOW_KEY] = window
    out[DAY_WINDOWS_KEY] = {k: v for k, v in per_day.items() if v}
    return out


def set_day_window(nt: dict, day: int, start: str | None = None, end: str | None = None) -> dict:
    out = dict(nt)
    per_day = {k: dict(v) for k, v in (out.get(DAY_WINDOWS_KEY) or {}).items()}
    w = per_day.setdefault(str(day), {})
    if start:
        w["start"] = start
    if end:
        w["end"] = end
    out[DAY_WINDOWS_KEY] = per_day
    return out


def with_day_window(ctx: TripContext, day: int, start: str | None, end: str | None) -> TripContext:
    """改完存储后，同一条消息里后面的操作也要用新的时间范围。"""
    per_day = dict(ctx.day_windows)
    old_start, old_end = per_day.get(day, (None, None))
    per_day[day] = (start or old_start, end or old_end)
    return replace(ctx, day_windows=per_day)
