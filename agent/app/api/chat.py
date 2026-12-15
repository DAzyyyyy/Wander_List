"""POST /api/itinerary/chat：行程页底部的 AI 对话框，一句话改行程。

用户说「今天累了不想玩了」「第二天的博物馆换一个」「把故宫挪到第三天」「全部往后推一小时」，
LLM 把它变成 replan 能执行的操作，这里逐个复用 replan 的排期和写库逻辑执行，再回一句话。

计划 → 执行 → 检查（11-20 起）：
- 第 1 轮：LLM 出 0–5 个操作，逐个执行；某个失败不影响其他的
- 有失败时第 2 轮：把执行结果（哪个失败、为什么）和改完的行程交回 LLM，让它换个做法再试一次
  （换候选、先删再加、挪到别的天）；没有别的办法就不动。全部成功不会多调一次 LLM
- 回复按执行后的真实结果写：失败的照实说；去掉了哪些站、哪顿饭排不下了，都会补进回复，
  不再沿用 LLM 执行前写好的「已经安排好了」
- 改完对涉及的那几天，给只有「午餐 / 晚餐」两个字的饭点补一家真实餐厅（meal_fill）

其他：
- LLM 只能用行程里出现过的 ref（"D2-3"），ref 在服务端换成 item id，模型碰不到 uuid
- LLM 不可用就只回提示、不改行程；不存对话记录：客户端带最近几轮 history 过来
"""

from __future__ import annotations

import json
import logging
import re
from dataclasses import dataclass, replace
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Request
from pydantic import BaseModel, Field, ValidationError, field_validator

from app.api.chat_en import en_message, en_title
from app.api.itinerary import (
    current_user,
    get_llm,
    get_poi_provider_factory,
    get_repo_factory,
)
from app.api.replan import (
    ReplanConstraints,
    ReplanRequest,
    _apply,
    _flag_new_poi,
    _plan,
    _Timer,
    _usable,
    _uuid,
    fill_meals,
    load_itinerary,
)
from app.errors import AgentError
from app.graph.candidates import ANY_CATEGORY, LOOKUP_LIMIT, is_sight, to_agent_poi
from app.graph.day_window import set_day_window, set_trip_window, with_day_window
from app.graph.meal_fill import placeholder_meals
from app.graph.meal_rules import MealNeeds, rank_restaurants
from app.graph.models import POI, TripContext, to_min
from app.graph.nodes import haversine_km
from app.graph.persist import MEAL_TITLE, PlanningError, meal_kind
from app.graph.replan import (
    ARRIVE_PREFIX,
    LEAVE_PREFIX,
    ReplanError,
    day_ctx,
    day_rows,
    diff_day,
    insert_as_update,
    meal_anchor,
    plan_add,
    plan_insert,
    plan_meal_insert,
    plan_meal_replace,
    plan_reflow,
    plan_relocate,
    plan_replace,
    poi_rows,
    rank_replacements,
    used_restaurants,
    window_row,
)
from app.graph.restaurants import WIDE_MIN_RATING, WIDE_RADIUS_M, is_restaurant
from app.llm.prompts import get_prompt
from app.llm.router import LLMRouter, LLMUnavailable
from providers import ProviderError

log = logging.getLogger(__name__)
router = APIRouter()

MESSAGE_MAX = 300
HISTORY_TURNS = 6
MAX_ACTIONS = 5
CHAT_TIMEOUT_S = 12.0
EDITABLE_KINDS = ("poi", "meal")
_HHMM = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")

ADD_MAX = 2  # 一次「再加点」最多加两站
ADD_RADIUS_M = 5000  # 加景点：在这一天其他景点附近找
ADD_MIN_RATING = 4.0
NAMED_MAX_KM = 60  # 按名字找的地方离出发点太远，多半是别的城市的同名地点

UNAVAILABLE_REPLY = "AI 助手暂时不可用，可以先点卡片右上角的 ⋯ 手动修改。"
LOCKED_HINT = "已锁定，先点卡片 ⋯ 解锁再改"

Op = Literal[
    "clear_day",
    "remove",
    "replace",
    "shift_time",
    "start_after",
    "leave_by",
    "add",
    "shift_all",
    "move",
    "swap",
    "replace_with",
    "add_named",
]
Meal = Literal["lunch", "dinner"]


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=MESSAGE_MAX * 2)


class ChatRequest(BaseModel):
    itinerary_id: str
    message: str = Field(min_length=1, max_length=MESSAGE_MAX)
    day_index: int | None = None  # 用户正在看的那一天（1 起），「今天」指它
    history: list[ChatTurn] = Field(default_factory=list)
    language: Literal["zh", "en"] = "zh"


class ChatAction(BaseModel):
    op: Op
    ref: str | None = None
    ref2: str | None = None  # swap：和谁互换
    day: int | None = None
    start_time: str | None = (
        None  # shift_time 的新开始时间；start_after / leave_by / shift_all 的时间
    )
    end_time: str | None = None  # shift_all：每天几点结束
    name: str | None = Field(
        default=None, max_length=40
    )  # replace_with / add_named：用户点名的地方
    count: int = Field(default=1, ge=1, le=ADD_MAX)  # add：加几站
    meal: Meal | None = None  # add / add_named：明确添加午餐 / 晚餐
    keep_meals: list[Meal] = Field(default_factory=list)  # clear_day：清空时留下这几顿饭

    @field_validator("start_time", "end_time")
    @classmethod
    def _hhmm(cls, v: str | None) -> str | None:
        if v is not None and not _HHMM.match(v):
            raise ValueError("要 HH:MM")
        return v


class ChatPlan(BaseModel):
    reply: str = ""
    actions: list[ChatAction] = Field(default_factory=list)


@dataclass
class Env:
    """一次对话请求里各个操作共用的东西。rows / ctx 随着操作执行更新。"""

    itinerary_id: str
    rows: list[dict]
    ctx: TripContext
    provider_name: str
    trip: dict
    repo: object
    poi_provider_factory: object
    background: BackgroundTasks
    repo_factory: object
    llm: object

    def day_ctx(self, day: int, rs: list[dict] | None = None) -> TripContext:
        return day_ctx(day_rows(self.rows, day) if rs is None else rs, self.ctx, day)

    async def reload(self) -> None:
        self.rows = await self.repo.list_items(self.itinerary_id)


# ---- 给 LLM 看的行程（ref 代替 uuid） ------------------------------------------------


def editable_by_day(rows: list[dict]) -> dict[int, list[dict]]:
    out: dict[int, list[dict]] = {}
    for r in sorted(rows, key=lambda r: (r["day_index"], r.get("sort_order") or 0)):
        if r["kind"] in EDITABLE_KINDS:
            out.setdefault(r["day_index"], []).append(r)
    return out


def ref_table(rows: list[dict]) -> dict[str, dict]:
    return {
        f"D{day}-{n}": r
        for day, items in editable_by_day(rows).items()
        for n, r in enumerate(items, start=1)
    }


def _hhmm(v) -> str:
    return str(v or "")[:5]


def itinerary_view(
    rows: list[dict], refs: dict[str, dict], ctx: TripContext | None = None
) -> list[dict]:
    by_id = {r["id"]: ref for ref, r in refs.items()}
    days = {r["day_index"] for r in rows} | set(range(1, (ctx.days if ctx else 0) + 1))
    out = []
    for d in sorted(days):
        rs = sorted(
            (r for r in rows if r["day_index"] == d), key=lambda r: r.get("sort_order") or 0
        )
        entry: dict = {
            "day": d,
            "items": [
                {
                    "ref": by_id[r["id"]],
                    "kind": r["kind"],
                    "title": r["title"],
                    "time": f"{_hhmm(r.get('start_time'))}-{_hhmm(r.get('end_time'))}",
                    "locked": bool(r.get("locked")),
                }
                for r in rs
                if r["id"] in by_id
            ],
        }
        if ctx is not None:  # 抵达 / 离开卡和不可见的单日时间范围都算
            dc = day_ctx(rs, ctx, d)
            if dc.daily_start != ctx.daily_start:
                entry["starts_after"] = dc.daily_start
            if dc.daily_end != ctx.daily_end:
                entry["ends_before"] = dc.daily_end
        else:
            if (a := window_row(rs, ARRIVE_PREFIX)) and a.get("start_time"):
                entry["starts_after"] = _hhmm(a["start_time"])
            if (lv := window_row(rs, LEAVE_PREFIX)) and lv.get("start_time"):
                entry["ends_before"] = _hhmm(lv["start_time"])
        out.append(entry)
    return out


# ---- LLM -------------------------------------------------------------------------


async def understand(
    llm: LLMRouter | None,
    body: ChatRequest,
    rows: list[dict],
    refs: dict[str, dict],
    ctx: TripContext,
    previous: list[dict] | None = None,
) -> tuple[ChatPlan | None, dict]:
    """返回 (计划, 元数据)。计划为 None 表示 LLM 不可用或两次都不合法。

    previous：第 2 轮用，上一轮每个操作的执行结果（成功 / 失败原因），rows 是改完之后的行程。
    """
    prompt = get_prompt("itinerary_chat")
    meta: dict = {"prompt": prompt.tag}
    if llm is None:
        return None, {**meta, "error": "no_llm"}
    current = body.day_index if body.day_index and 1 <= body.day_index <= ctx.days else 1
    data: dict = {
        "itinerary": itinerary_view(rows, refs, ctx),
        "daily_window": {"start": ctx.daily_start, "end": ctx.daily_end},
        "days": ctx.days,
        "current_day": current,
        "history": [t.model_dump() for t in body.history[-HISTORY_TURNS:]],
        "message": body.message.strip(),
        "language": body.language,
    }
    if previous is not None:
        data["previous_attempt"] = previous
    payload = json.dumps(data, ensure_ascii=False)
    for attempt in (1, 2):
        try:
            result = await llm.complete_with_meta(
                [
                    {"role": "system", "content": prompt.text},
                    {"role": "user", "content": payload},
                ],
                json_mode=True,
                max_tokens=500,
                timeout_s=CHAT_TIMEOUT_S,
            )
        except LLMUnavailable as e:
            log.warning("itinerary_chat_llm_unavailable: %s", type(e).__name__)
            return None, {**meta, "error": "llm_unavailable"}
        try:
            plan = ChatPlan.model_validate(_loads(result.text))
        except (ValueError, TypeError, ValidationError):
            log.warning("itinerary_chat_invalid attempt=%s", attempt)
            meta["invalid_attempts"] = attempt
            continue
        meta["model"] = result.model_returned or result.model_requested
        return plan, meta
    return None, meta


def _loads(text: str) -> dict:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`")
        cleaned = cleaned[cleaned.find("{") :]
    data = json.loads(cleaned)
    if not isinstance(data, dict):
        raise TypeError("不是 JSON 对象")
    return data


def _explicit_meal(message: str) -> Meal | None:
    """明确的饭点不交给模型猜，避免“安排晚餐”退化成普通的加景点。"""
    if re.search(r"午饭|午餐", message):
        return "lunch"
    if re.search(r"晚饭|晚餐", message):
        return "dinner"
    return None


def _with_meal(plan: ChatPlan, message: str) -> ChatPlan:
    if meal := _explicit_meal(message):
        plan.actions = [
            a.model_copy(update={"meal": meal}) if a.op == "add" and a.meal is None else a
            for a in plan.actions
        ]
    return plan


# ---- 入口 -------------------------------------------------------------------------


@router.post("/itinerary/chat")
async def chat(
    body: ChatRequest,
    request: Request,
    background: BackgroundTasks,
    user_id: Annotated[str, Depends(current_user)],
    repo_factory: Annotated[object, Depends(get_repo_factory)],
    poi_provider_factory: Annotated[object, Depends(get_poi_provider_factory)],
    llm: Annotated[object, Depends(get_llm)],
) -> dict:
    itinerary_id = _uuid(body.itinerary_id, "itinerary_id")
    repo = repo_factory()
    try:
        rows, trip, ctx, provider_name = await load_itinerary(repo, itinerary_id, user_id)
        env = Env(
            itinerary_id, rows, ctx, provider_name, trip, repo,
            poi_provider_factory, background, repo_factory, llm,
        )  # fmt: skip
        refs = ref_table(rows)
        plan, meta = await understand(llm, body, rows, refs, ctx)
        if plan is None:
            unavailable = (
                "The AI trip editor is temporarily unavailable. You can still edit a card from its ⋯ menu."
                if body.language == "en"
                else UNAVAILABLE_REPLY
            )
            return _response(unavailable, [], [], meta)
        plan = _with_meal(plan, body.message)
        before = rows

        # 第 1 轮
        results = await _execute(plan.actions, refs, env)
        lead = plan.reply

        # 第 2 轮：有失败的，把结果交回模型换个做法再试一次
        retried: list[dict] = []
        if any(not r["ok"] for r in results):
            refs2 = ref_table(env.rows)
            previous = [_public(r) for r in results]
            retry, retry_meta = await understand(llm, body, env.rows, refs2, env.ctx, previous)
            meta["retry"] = {k: v for k, v in retry_meta.items() if k != "prompt"}
            if retry is not None and retry.actions:
                retried = await _execute(_with_meal(retry, body.message).actions, refs2, env)
                lead = retry.reply

        everything = results + retried
        days = set().union(*(r.pop("_days", set()) for r in everything))
        removed = set().union(*(r.pop("_removed", set()) for r in everything))
        affected = [i for r in everything for i in r.pop("_affected", [])]

        lost = _lost_meals(before, env.rows, days, removed)
        if days and placeholder_meals([r for r in env.rows if r["day_index"] in days]):
            affected += await fill_meals(
                repo, poi_provider_factory, trip, env.ctx, itinerary_id, days
            )

        failed = [r for r in retried if not r["ok"]] if retried else [
            r for r in results if not r["ok"]
        ]  # fmt: skip
        reply = compose_reply(lead, everything, failed, lost, language=body.language)
        meta["actions"] = len(results)
        meta["retried"] = len(retried)
        meta["failed"] = len(failed)
        return _response(
            reply, [_public(r) for r in everything], list(dict.fromkeys(affected)), meta
        )
    finally:
        await repo.aclose()


async def _execute(actions: list[ChatAction], refs: dict[str, dict], env: Env) -> list[dict]:
    results = []
    for action in actions[:MAX_ACTIONS]:
        try:
            outcome = await _run_action(action, refs, env)
        except ReplanError as e:
            outcome = _fail(action, None, e.message)
        except (AgentError, PlanningError) as e:
            outcome = _fail(action, None, getattr(e, "message", None) or str(e))
        results.append(outcome)
        if outcome["ok"]:
            await env.reload()  # 下一个操作基于改完的行程排期
    return results


# ---- 回复：按执行后的真实结果写 ---------------------------------------------------------


def compose_reply(
    lead: str,
    results: list[dict],
    failed: list[dict],
    lost: list[str],
    language: Literal["zh", "en"] = "zh",
) -> str:
    if language == "en":
        return _compose_reply_en(lead, results, failed, lost)
    ok = [r for r in results if r["ok"]]
    if not results:
        reply = lead.strip()[:120]
        return reply if not reply or reply[-1] in "。！？!?." else reply + "。"
    if failed:
        # LLM 的 reply 在执行前生成，不能在失败时继续声称“已经安排好了”
        reply = f"已完成 {len(ok)} 处修改。" if ok else "这次没有修改行程。"
    else:
        reply = lead.strip()[:120] or "好的，已经改好了。"
        if reply[-1] not in "。！？!?.":
            reply += "。"
    moved = [f"「{m['title']}」挪到了第 {m['day']} 天" for r in ok for m in r.get("moved") or []]
    if moved:
        reply += "、".join(moved) + "。"
    dropped = [t for r in ok for t in r.get("dropped") or []]
    if dropped:
        reply += f"时间不够，去掉了：{'、'.join(dict.fromkeys(dropped))}。"
    added = [t for r in ok for t in r.get("added") or []]
    if added:
        reply += f"加上了：{'、'.join(added)}。"
    if lost:
        reply += f"{'、'.join(lost)}排不下了，已去掉。"
    notes = [r["message"] for r in ok if r.get("message")]  # 部分成功（比如有几天锁定了没动）
    if notes:
        reply += "；".join(notes) + "。"
    if failed:
        reason = "；".join(f"{r['title'] or '这一项'}：{r['message']}" for r in failed)
        reply += f"有 {len(failed)} 处没改成（{reason}）"
    return reply


def _compose_reply_en(lead: str, results: list[dict], failed: list[dict], lost: list[str]) -> str:
    """英文版：结构和中文版一样。系统写的提示语、天数标签按模板翻成英文（chat_en），地名保持原样。"""
    ok = [r for r in results if r["ok"]]
    if not results:
        return lead.strip()[:240]
    reply = (
        (f"Completed {len(ok)} change(s)." if ok else "No changes were made.")
        if failed
        else (lead.strip()[:240] or "Done — your itinerary has been updated.")
    )
    if reply and reply[-1] not in ".!?":
        reply += "."
    moved = [
        f"Moved “{en_title(m['title'])}” to day {m['day']}"
        for r in ok
        for m in r.get("moved") or []
    ]
    if moved:
        reply += " " + "; ".join(moved) + "."
    dropped = [en_title(t) for r in ok for t in r.get("dropped") or []]
    if dropped:
        reply += f" Removed for timing: {', '.join(dict.fromkeys(dropped))}."
    added = [en_title(t) for r in ok for t in r.get("added") or []]
    if added:
        reply += f" Added: {', '.join(added)}."
    if lost:
        reply += f" Could not fit: {', '.join(en_title(t) for t in lost)}."
    notes = [en_message(r["message"]) for r in ok if r.get("message")]
    if notes:
        reply += " " + "; ".join(n[0].upper() + n[1:] for n in notes) + "."
    if failed:
        reasons = "; ".join(
            f"{en_title(r['title'] or '这一项')}: {en_message(r.get('message'))}" for r in failed
        )
        reply += f" {len(failed)} change(s) could not be completed ({reasons})."
    return reply


def _lost_meals(
    before: list[dict], after: list[dict], days: set[int], removed: set[str]
) -> list[str]:
    """没被明确删除、却因为重排没了的饭（11-20：AI 说「保留了晚饭」，实际晚饭被删了）。"""
    now = {r["id"] for r in after}
    lost = []
    for r in sorted(before, key=lambda r: (r["day_index"], r.get("sort_order") or 0)):
        if r["kind"] != "meal" or r["day_index"] not in days or r["id"] in now | removed:
            continue
        kind = meal_kind(r["title"])
        lost.append(f"第 {r['day_index']} 天的{MEAL_TITLE.get(kind or '', '用餐')}")
    return lost


# ---- 执行 -------------------------------------------------------------------------


async def _run_action(action: ChatAction, refs: dict[str, dict], env: Env) -> dict:
    op = action.op
    if op == "clear_day":
        return await _clear_day(action, env)
    if op in ("start_after", "leave_by"):
        return await _set_window(action, env)
    if op == "shift_all":
        return await _shift_all(action, env)
    if op == "add":
        if action.meal is not None:
            return await _add_meal(action, env)
        return await _add_stops(action, env)
    if op == "add_named":
        return await _add_named(action, env)
    if op in ("move", "swap"):
        return await _relocate(action, refs, env)

    current, failure = _target(action, action.ref, refs, env)
    if failure:
        return failure
    if op == "replace_with":
        return await _replace_with(action, current, env)

    req = ReplanRequest(
        itinerary_id=env.itinerary_id,
        action=op,
        item_id=current["id"],
        start_time=action.start_time,
        constraints=ReplanConstraints(),
    )
    try:
        changes, new_poi = await _plan(
            req, env.itinerary_id, env.rows, env.ctx, env.provider_name, env.trip, env.repo,
            env.poi_provider_factory, _Timer(),
        )  # fmt: skip
        item, affected = await _apply(env.repo, changes, env.rows, new_poi, env.ctx.city)
    except ReplanError as e:
        return _fail(action, current["title"], e.message)
    except (AgentError, PlanningError) as e:
        return _fail(action, current["title"], getattr(e, "message", None) or str(e))
    _flag(env, item, new_poi)
    return {
        "op": op,
        "item_id": current["id"],
        "title": current["title"],
        "new_title": (item or {}).get("title") if op == "replace" else None,
        "ok": True,
        "_affected": affected,
        "_days": {current["day_index"]},
        "_removed": {current["id"]} if op == "remove" else set(),
    }


def _target(action: ChatAction, ref: str | None, refs: dict[str, dict], env: Env):
    """ref → 当前行。返回 (行, None) 或 (None, 失败结果)。"""
    row = refs.get(ref or "")
    if row is None:
        return None, _fail(action, None, "没找到要改的那一项")
    current = next((r for r in env.rows if r["id"] == row["id"]), None)
    if current is None:  # 前面的操作已经把它删掉了（比如先清空了这一天）
        return None, _fail(action, row["title"], "已经被删掉了")
    if current.get("locked"):
        return None, _fail(action, current["title"], LOCKED_HINT)
    return current, None


def _day_label(action: ChatAction, env: Env) -> tuple[int | None, str | None, dict | None]:
    day = action.day
    if day is None or not 1 <= day <= env.ctx.days:
        return None, None, _fail(action, None, "没找到这一天")
    return day, f"第 {day} 天", None


async def _clear_day(action: ChatAction, env: Env) -> dict:
    """删掉这一天没锁定的景点和用餐（keep_meals 里的饭留着）；住宿、交通、锁定的留着。"""
    day, label, failure = _day_label(action, env)
    if failure:
        return failure
    items = editable_by_day(env.rows).get(day, [])
    keep = set(action.keep_meals)
    gone = [
        r
        for r in items
        if not r.get("locked") and not (r["kind"] == "meal" and meal_kind(r["title"]) in keep)
    ]
    if not gone:
        msg = "这一天的安排都锁定了" if items else "这一天本来就没有安排"
        return _fail(action, label, msg)
    ids = [r["id"] for r in gone]
    await env.repo.delete_items(ids)
    return {"op": "clear_day", "day": day, "title": label, "ok": True,
            "_affected": ids, "_days": {day}, "_removed": set(ids)}  # fmt: skip


async def _timings(env: Env) -> tuple[str | None, dict]:
    """行程对应的 agent_runs.node_timings（每天的时间范围存在这里，见 day_window.py）。"""
    itin = await env.repo.get_itinerary(env.itinerary_id)
    run_id = (itin or {}).get("agent_run_id")
    run = await env.repo.get_run(run_id) if run_id else None
    if not run:
        return None, {}
    return run_id, dict(run.get("node_timings") or {})


async def _set_window(action: ChatAction, env: Env) -> dict:
    """「第一天 3 点才到」「最后一天 4 点去机场」「第二天上午有事」：这一天只在这段时间里排。

    第一天几点到、最后一天几点走 → 可见的「抵达 / 离开」卡（真实的行程信息）；
    中间某天 → 不插卡，只记这一天的时间范围（11-20：每天早上都出现「抵达北京」）。
    排不下的景点去掉，饭照排（晚饭是硬约束）。
    """
    day, label, failure = _day_label(action, env)
    if failure:
        return failure
    at = action.start_time
    if not at:
        return _fail(action, label, "没说几点")
    arriving = action.op == "start_after"
    prefix = ARRIVE_PREFIX if arriving else LEAVE_PREFIX
    rs = day_rows(env.rows, day)
    existing = window_row(rs, prefix)
    affected: list[str] = []
    visible = day == 1 if arriving else day == env.ctx.days
    run_id, nt = (None, {}) if visible else await _timings(env)
    if visible or run_id is None:  # 老行程没有 run 记录：退回插卡
        marker = {
            "start_time": at,
            "end_time": at,
            "duration_min": 0,
            "notes": f"{at} 之后再开始玩" if arriving else f"{at} 之前结束游玩",
        }
        if existing:
            await env.repo.update_item(existing["id"], marker)
            affected.append(existing["id"])
        else:
            row = {
                "itinerary_id": env.itinerary_id,
                "day_index": day,
                "kind": "transit",
                "title": f"{prefix}{env.ctx.city}",
                "sort_order": 0 if arriving else 999,
                "locked": False,
                **marker,
            }
            affected += [r["id"] for r in await env.repo.insert_items([row])]
    else:
        start, end = (at, None) if arriving else (None, at)
        await env.repo.update_run(run_id, {"node_timings": set_day_window(nt, day, start, end)})
        env.ctx = with_day_window(env.ctx, day, start, end)
        if existing:  # 之前误插的卡：时间范围改记在不可见的地方
            await env.repo.delete_items([existing["id"]])
            affected.append(existing["id"])
    await env.reload()
    rs = day_rows(env.rows, day)
    try:
        ch, dropped = plan_reflow(
            rs, env.day_ctx(day, rs), day - 1, env.provider_name, env.itinerary_id, day
        )
        _, aff = await _apply(env.repo, ch, env.rows, None, env.ctx.city)
    except ReplanError as e:
        return _fail(action, label, e.message)
    return {
        "op": action.op,
        "day": day,
        "title": label,
        "ok": True,
        "dropped": [r["title"] for r in dropped],
        "_affected": affected + aff,
        "_days": {day},
        "_removed": set(ch.deletes),  # 时间范围外的饭本来就该没了，不算「排不下」
    }


async def _shift_all(action: ChatAction, env: Env) -> dict:
    """「全部行程往晚移一小时」：改整个行程每天的开始 / 结束时间，不插卡，每天各自重排。

    第一天的抵达卡、最后一天的离开卡留着（真实的到达 / 离开时间）；
    中间几天之前误插的抵达 / 离开卡删掉（被整体时间取代）。
    """
    start, end = action.start_time, action.end_time
    label = "每天"
    if not start and not end:
        return _fail(action, label, "没说几点")
    new_start, new_end = start or env.ctx.daily_start, end or env.ctx.daily_end
    if to_min(new_end) - to_min(new_start) < 120:
        return _fail(action, label, f"{new_start}–{new_end} 太短了，排不了行程")
    run_id, nt = await _timings(env)
    stale = [
        r["id"]
        for r in env.rows
        if r["kind"] == "transit"
        and (
            (start and r["day_index"] != 1 and (r.get("title") or "").startswith(ARRIVE_PREFIX))
            or (
                end
                and r["day_index"] != env.ctx.days
                and (r.get("title") or "").startswith(LEAVE_PREFIX)
            )
        )
    ]
    if stale:
        await env.repo.delete_items(stale)
    if run_id is not None:
        await env.repo.update_run(run_id, {"node_timings": set_trip_window(nt, start, end)})
    per_day = {
        d: (None if start else s, None if end else e) for d, (s, e) in env.ctx.day_windows.items()
    }
    # with_trip_window：设了工作日 / 周末时间的用户，「全部往后推」也要生效
    env.ctx = replace(env.ctx.with_trip_window(start, end), day_windows=per_day)
    await env.reload()

    affected, dropped, failed_days, removed = list(stale), [], [], set()
    for day in range(1, env.ctx.days + 1):
        rs = day_rows(env.rows, day)
        if not rs:
            continue
        try:
            ch, gone = plan_reflow(
                rs, env.day_ctx(day, rs), day - 1, env.provider_name, env.itinerary_id, day
            )
        except ReplanError:
            failed_days.append(day)
            continue
        _, aff = await _apply(env.repo, ch, env.rows, None, env.ctx.city)
        affected += aff
        dropped += [r["title"] for r in gone]
        removed |= set(ch.deletes)
    await env.reload()
    if failed_days and len(failed_days) == env.ctx.days:
        return _fail(action, label, "锁定的安排和新的时间冲突，先解锁再改")
    result = {
        "op": "shift_all",
        "title": label,
        "ok": True,
        "dropped": dropped,
        "_affected": affected,
        "_days": set(range(1, env.ctx.days + 1)),
        "_removed": removed,
    }
    if failed_days:
        result["message"] = f"第 {'、'.join(map(str, failed_days))} 天有锁定的安排，没动"
    return result


async def _relocate(action: ChatAction, refs: dict[str, dict], env: Env) -> dict:
    """move：把一站挪到另一天；swap：两站互换日子。行 id 不变，卡片不闪；涉及的天各自重排。"""
    a, failure = _target(action, action.ref, refs, env)
    if failure:
        return failure
    if a["kind"] != "poi":
        return _fail(action, a["title"], "用餐不能挪到别的天，可以在那天说「加晚饭」")
    if action.op == "move":
        day, _, failure = _day_label(action, env)
        if failure:
            return failure
        if a["day_index"] == day:
            return _fail(action, a["title"], f"本来就在第 {day} 天")
        moves = {a["id"]: day}
        moved = [{"title": a["title"], "day": day}]
    else:
        b, failure = _target(action, action.ref2, refs, env)
        if failure:
            return failure
        if b["kind"] != "poi":
            return _fail(action, b["title"], "用餐不能和景点互换")
        if a["day_index"] == b["day_index"]:
            return _fail(action, a["title"], "同一天里的先后顺序按路线自动排，不用互换")
        moves = {a["id"]: b["day_index"], b["id"]: a["day_index"]}
        moved = [
            {"title": a["title"], "day": b["day_index"]},
            {"title": b["title"], "day": a["day_index"]},
        ]
    try:
        ch, dropped = plan_relocate(
            env.rows,
            moves,
            lambda rs, d: day_ctx(rs, env.ctx, d),
            env.provider_name,
            env.itinerary_id,
        )
    except ReplanError as e:
        return _fail(action, a["title"], f"挪过去排不下（{e.message}）")
    _, affected = await _apply(env.repo, ch, env.rows, None, env.ctx.city)
    return {
        "op": action.op,
        "item_id": a["id"],
        "title": a["title"],
        "ok": True,
        "moved": moved,
        "dropped": [r["title"] for r in dropped],
        "_affected": affected,
        "_days": {a["day_index"], *moves.values()},
    }


# ---- 按名字找地方：「换成故宫」「第二天加上宽窄巷子」「晚饭去海底捞」 -----------------------------


async def _find_named(env: Env, name: str, near: tuple[float, float], kind: str):
    """搜城市里叫这个名字的地方。kind：sight / restaurant / any（先景点后餐厅）。

    名字对得上的优先；对不上时景点取第一个、餐厅取离 near 最近的（连锁店选最近的一家）。
    离出发点超过 60km 的不要（多半是别的城市的同名地点）。返回 agent 的 POI 或 None。
    地图服务出错抛 ProviderError。
    """
    provider = env.poi_provider_factory(env.trip, env.repo)
    category = "restaurant" if kind == "restaurant" else ANY_CATEGORY
    found = await provider.search(env.ctx.city, category, name, LOOKUP_LIMIT)
    base = (env.ctx.base_lat, env.ctx.base_lng)
    found = [p for p in found if haversine_km(*base, p.lat, p.lng) <= NAMED_MAX_KM]

    def named(ps: list) -> list:
        return [p for p in ps if name in p.name or p.name in name]

    sights = [p for p in found if is_sight(p)] if kind != "restaurant" else []
    rests = (
        [p for p in found if is_restaurant(p)] if kind != "sight" else []
    )  # 点名的店，快餐也照去

    def nearest(ps: list):
        return to_agent_poi(
            min(ps, key=lambda p: haversine_km(*near, p.lat, p.lng)), ["restaurant"]
        )

    if named(sights):
        return to_agent_poi(named(sights)[0], [])
    if named(rests):
        return nearest(named(rests))
    if sights:
        return to_agent_poi(sights[0], [])
    return nearest(rests) if rests else None


def _where(env: Env, poi_id: str) -> dict | None:
    return next((r for r in env.rows if r.get("poi_id") == poi_id), None)


def _center(rows: list[dict], env: Env) -> tuple[float, float]:
    stops = poi_rows(rows)
    if not stops:
        return env.ctx.base_lat, env.ctx.base_lng
    return sum(r["lat"] for r in stops) / len(stops), sum(r["lng"] for r in stops) / len(stops)


async def _replace_with(action: ChatAction, target: dict, env: Env) -> dict:
    """把这一项换成用户点名的地方。景点排不下时去掉当天优先级最低的其他站腾位置（回复里会说）。"""
    title, name = target["title"], (action.name or "").strip()
    if not name:
        return _fail(action, title, "没说换成哪里")
    day = target["day_index"]
    rs = day_rows(env.rows, day)
    dctx = env.day_ctx(day, rs)
    is_meal = target["kind"] == "meal"
    near = meal_anchor(rs, target, dctx) if is_meal else (target["lat"], target["lng"])
    try:
        new = await _find_named(env, name, near, "restaurant" if is_meal else "sight")
    except ProviderError:
        return _fail(action, title, "地图服务暂时不可用")
    if new is None:
        return _fail(action, title, f"在{env.ctx.city}没找到「{name}」")
    if (other := _where(env, new.poi_id)) is not None:
        return _fail(
            action, title, f"「{new.name}」已经在第 {other['day_index']} 天了，可以让我把它挪过来"
        )
    dropped: list[dict] = []
    if is_meal:
        try:
            new, ch = plan_meal_replace(rs, target, [new], dctx, day - 1)
        except ReplanError:
            return _fail(action, title, f"「{new.name}」这个时段不营业")
    else:
        try:
            new, sim = plan_replace(rs, target, [new], dctx, day - 1, env.provider_name)
            ch = diff_day(rs, sim, env.itinerary_id, day, replaced=(target["id"], new))
        except ReplanError:
            rest = [r for r in rs if r["id"] != target["id"]]
            try:
                ch, dropped = plan_reflow(
                    rest, dctx, day - 1, env.provider_name, env.itinerary_id, day, extra=[new]
                )
            except ReplanError as e:
                return _fail(action, title, f"「{new.name}」排不进这一天（{e.message}）")
            ch = insert_as_update(ch, new.poi_id, target["id"])
    item, affected = await _apply(env.repo, ch, env.rows, new, env.ctx.city)
    _flag(env, item, new)
    return {
        "op": "replace_with",
        "item_id": target["id"],
        "title": title,
        "new_title": (item or {}).get("title") or new.name,
        "ok": True,
        "dropped": [r["title"] for r in dropped],
        "_affected": affected,
        "_days": {day},
    }


async def _add_named(action: ChatAction, env: Env) -> dict:
    """在这一天加上用户点名的地方：景点排不下就腾位置；餐厅（或 meal 指定了饭点）排成一顿饭。"""
    day, label, failure = _day_label(action, env)
    if failure:
        return failure
    name = (action.name or "").strip()
    if not name:
        return _fail(action, label, "没说加哪里")
    rs = day_rows(env.rows, day)
    dctx = env.day_ctx(day, rs)
    near = _center(rs, env)
    try:
        # meal 指定了饭点只找餐厅；否则景点、餐厅都行（「加上海底捞」排成一顿饭）
        new = await _find_named(env, name, near, "restaurant" if action.meal else "any")
    except ProviderError:
        return _fail(action, label, "地图服务暂时不可用")
    if new is None:
        return _fail(action, label, f"在{env.ctx.city}没找到「{name}」")
    if (other := _where(env, new.poi_id)) is not None:
        return _fail(
            action, label, f"「{new.name}」已经在第 {other['day_index']} 天了，可以让我把它挪过来"
        )
    dropped: list[dict] = []
    try:
        if "restaurant" in new.tags:
            ch = plan_meal_insert(
                rs, new, dctx, day - 1, env.provider_name, env.itinerary_id, action.meal,
                make_room=action.meal is not None,
            )  # fmt: skip
            dropped = ch.dropped
        else:
            try:
                sim = plan_insert(rs, new, dctx, day - 1, env.provider_name)
                ch = diff_day(rs, sim, env.itinerary_id, day)
            except ReplanError:  # 排不下：去掉这天优先级最低的其他景点腾位置
                ch, dropped = plan_reflow(
                    rs, dctx, day - 1, env.provider_name, env.itinerary_id, day, extra=[new]
                )
    except ReplanError as e:
        return _fail(action, label, f"「{new.name}」排不进这一天（{e.message}）")
    item, affected = await _apply(env.repo, ch, env.rows, new, env.ctx.city)
    _flag(env, item, new)
    return {
        "op": "add_named",
        "day": day,
        "title": label,
        "ok": True,
        "added": [new.name],
        "dropped": [r["title"] for r in dropped],
        "_affected": affected,
        "_days": {day},
    }


# ---- 附近随便加：「再加点」「安排个晚饭」 ---------------------------------------------------


async def _add_stops(action: ChatAction, env: Env) -> dict:
    """「下午太空了，再加点」：在这一天其他景点附近找评分高、排得进去的景点补上。"""
    day, label, failure = _day_label(action, env)
    if failure:
        return failure
    lat, lng = _center(day_rows(env.rows, day), env)
    try:
        provider = env.poi_provider_factory(env.trip, env.repo)
        found = await provider.nearby(lat, lng, ADD_RADIUS_M, "attraction", ADD_MIN_RATING)
    except ProviderError:
        return _fail(action, label, "地图服务暂时不可用")
    pool = [to_agent_poi(p, []) for p in found if p.category == "attraction" and _usable(p)]
    added: list[str] = []
    affected: list[str] = []
    for _ in range(action.count):
        rs = day_rows(env.rows, day)
        exclude = {r["poi_id"] for r in env.rows if r.get("poi_id")}
        ranked = rank_replacements(pool, {"lat": lat, "lng": lng}, exclude, env.ctx)
        try:
            new_poi, sim = plan_add(rs, ranked, env.day_ctx(day, rs), day - 1, env.provider_name)
        except ReplanError as e:
            if added:
                break  # 加了一站，第二站排不下就算了
            return _fail(action, label, e.message)
        ch = diff_day(rs, sim, env.itinerary_id, day)
        _, aff = await _apply(env.repo, ch, env.rows, new_poi, env.ctx.city)
        added.append(new_poi.name)
        affected += aff
        await env.reload()
    return {"op": "add", "day": day, "title": label, "ok": True, "added": added,
            "_affected": affected, "_days": {day}}  # fmt: skip


async def _add_meal(action: ChatAction, env: Env) -> dict:
    """为指定日期补一顿午餐或晚餐，并写入真实餐厅而不是景点占位。"""
    day, label, failure = _day_label(action, env)
    if failure:
        return failure
    rs = day_rows(env.rows, day)
    lat, lng = _center(rs, env)
    try:
        provider = env.poi_provider_factory(env.trip, env.repo)
        found = await provider.nearby(lat, lng, WIDE_RADIUS_M, "restaurant", WIDE_MIN_RATING)
    except ProviderError:
        return _fail(action, label, "地图服务暂时不可用")

    # 挑法和生成同一套规则（meal_rules）。没说哪顿时 kind=None，放进哪顿由 plan_meal_insert 按店的类型决定
    used_ids, used_brands = used_restaurants(env.rows)
    needs = MealNeeds(
        kind=action.meal, diet=tuple(env.ctx.diet), used_ids=used_ids, used_brands=used_brands
    )
    candidates = rank_restaurants((p for p in found if is_restaurant(p)), needs)
    last_error = "附近没有合适的餐厅"
    for candidate in candidates[:10]:
        restaurant = to_agent_poi(candidate, ["restaurant"])
        try:
            changes = plan_meal_insert(
                rs, restaurant, env.day_ctx(day, rs), day - 1, env.provider_name,
                env.itinerary_id, action.meal, make_room=action.meal is not None,
            )  # fmt: skip
        except ReplanError as exc:
            last_error = exc.message
            continue
        _, affected = await _apply(env.repo, changes, env.rows, restaurant, env.ctx.city)
        return {"op": "add", "day": day, "title": label, "ok": True,
                "added": [restaurant.name], "dropped": [r["title"] for r in changes.dropped],
                "_affected": affected, "_days": {day}}  # fmt: skip
    return _fail(action, label, last_error)


# ---- 小工具 -----------------------------------------------------------------------


def _flag(env: Env, item: dict | None, poi: POI | None) -> None:
    """新景点的购票 / 预约角标放到响应之后判断（餐厅不判断）。"""
    if poi is not None and item and "restaurant" not in poi.tags:
        env.background.add_task(_flag_new_poi, env.repo_factory, env.llm, item, poi, env.ctx.city)


def _fail(action: ChatAction, title: str | None, message: str) -> dict:
    return {"op": action.op, "title": title, "ok": False, "message": message}


def _public(r: dict) -> dict:
    """返回给客户端 / 交回给 LLM 的字段（去掉内部用的 _affected 等）。"""
    return {k: v for k, v in r.items() if not k.startswith("_")}


def _response(reply: str, results: list[dict], affected: list[str], meta: dict) -> dict:
    print(
        json.dumps({"severity": "INFO", "message": "itinerary_chat", **meta}, ensure_ascii=False),
        flush=True,
    )
    return {"reply": reply, "actions": results, "affected_item_ids": affected}
