"""POST /api/itinerary/chat：行程页底部的 AI 对话框，一句话改行程。

用户说「今天累了不想玩了」「第二天的博物馆换一个」「下午那家店不想去」，
LLM 把它变成 replan 能执行的操作（clear_day / remove / replace / shift_time），
这里逐个复用 replan 的排期和写库逻辑执行，再回一句话。

- 每条消息调一次 LLM（JSON mode，不合法重试 1 次）；LLM 不可用就只回提示、不改行程
- LLM 只能用行程里出现过的 ref（"D2-3"），ref 在服务端换成 item id，模型碰不到 uuid
- 一条消息最多执行 5 个操作；某个失败不影响其他的，失败原因拼进回复
- 不存对话记录：客户端带最近几轮 history 过来
"""

from __future__ import annotations

import json
import logging
import re
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Request
from pydantic import BaseModel, Field, ValidationError, field_validator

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
    _uuid,
    load_itinerary,
)
from app.errors import AgentError
from app.graph.persist import PlanningError
from app.graph.replan import Changes, ReplanError
from app.llm.prompts import get_prompt
from app.llm.router import LLMRouter, LLMUnavailable

log = logging.getLogger(__name__)
router = APIRouter()

MESSAGE_MAX = 300
HISTORY_TURNS = 6
MAX_ACTIONS = 5
CHAT_TIMEOUT_S = 12.0
EDITABLE_KINDS = ("poi", "meal")
_HHMM = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
_REF = re.compile(r"^D(\d+)-(\d+)$")

UNAVAILABLE_REPLY = "AI 助手暂时不可用，可以先点卡片右上角的 ⋯ 手动修改。"


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=MESSAGE_MAX * 2)


class ChatRequest(BaseModel):
    itinerary_id: str
    message: str = Field(min_length=1, max_length=MESSAGE_MAX)
    day_index: int | None = None  # 用户正在看的那一天（1 起），「今天」指它
    history: list[ChatTurn] = Field(default_factory=list)


class ChatAction(BaseModel):
    op: Literal["clear_day", "remove", "replace", "shift_time"]
    ref: str | None = None
    day: int | None = None
    start_time: str | None = None

    @field_validator("start_time")
    @classmethod
    def _hhmm(cls, v: str | None) -> str | None:
        if v is not None and not _HHMM.match(v):
            raise ValueError("要 HH:MM")
        return v


class ChatPlan(BaseModel):
    reply: str = ""
    actions: list[ChatAction] = Field(default_factory=list)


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


def itinerary_view(rows: list[dict], refs: dict[str, dict]) -> list[dict]:
    by_id = {r["id"]: ref for ref, r in refs.items()}
    days: dict[int, list[dict]] = {}
    for r in sorted(rows, key=lambda r: (r["day_index"], r.get("sort_order") or 0)):
        if r["id"] in by_id:
            days.setdefault(r["day_index"], []).append(
                {
                    "ref": by_id[r["id"]],
                    "kind": r["kind"],
                    "title": r["title"],
                    "time": f"{_hhmm(r.get('start_time'))}-{_hhmm(r.get('end_time'))}",
                    "locked": bool(r.get("locked")),
                }
            )
    return [{"day": d, "items": items} for d, items in sorted(days.items())]


# ---- LLM -------------------------------------------------------------------------


async def understand(
    llm: LLMRouter | None, body: ChatRequest, rows: list[dict], refs: dict[str, dict], days: int
) -> tuple[ChatPlan | None, dict]:
    """返回 (计划, 元数据)。计划为 None 表示 LLM 不可用或两次都不合法。"""
    prompt = get_prompt("itinerary_chat")
    meta: dict = {"prompt": prompt.tag}
    if llm is None:
        return None, {**meta, "error": "no_llm"}
    current = body.day_index if body.day_index and 1 <= body.day_index <= days else 1
    payload = json.dumps(
        {
            "itinerary": itinerary_view(rows, refs),
            "current_day": current,
            "history": [t.model_dump() for t in body.history[-HISTORY_TURNS:]],
            "message": body.message.strip(),
        },
        ensure_ascii=False,
    )
    for attempt in (1, 2):
        try:
            result = await llm.complete_with_meta(
                [
                    {"role": "system", "content": prompt.text},
                    {"role": "user", "content": payload},
                ],
                json_mode=True,
                max_tokens=400,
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


# ---- 执行 -------------------------------------------------------------------------


def _clear_day(rows: list[dict], day: int) -> tuple[Changes, list[dict]]:
    """删掉这一天没锁定的景点和用餐；住宿、交通、锁定的留着。"""
    items = editable_by_day(rows).get(day, [])
    gone = [r for r in items if not r.get("locked")]
    return Changes(deletes=[r["id"] for r in gone]), [r for r in items if r.get("locked")]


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
        refs = ref_table(rows)
        plan, meta = await understand(llm, body, rows, refs, ctx.days)
        if plan is None:
            return _response(UNAVAILABLE_REPLY, [], [], meta)

        results: list[dict] = []
        affected: list[str] = []
        for action in plan.actions[:MAX_ACTIONS]:
            outcome = await _run_action(
                action, refs, rows, itinerary_id, ctx, provider_name, trip, repo,
                poi_provider_factory, background, repo_factory, llm,
            )  # fmt: skip
            results.append(outcome)
            affected += outcome.pop("_affected", [])
            if outcome["ok"]:
                rows = await repo.list_items(itinerary_id)  # 下一个操作基于改完的行程排期

        reply = plan.reply.strip()[:120] or ("好的，已经改好了。" if results else "")
        failed = [r for r in results if not r["ok"]]
        if failed:
            reason = "；".join(f"{r['title'] or '这一项'}：{r['message']}" for r in failed)
            reply = (reply + " " if reply else "") + f"有 {len(failed)} 处没改成（{reason}）"
        meta["actions"] = len(results)
        meta["failed"] = len(failed)
        return _response(reply, results, list(dict.fromkeys(affected)), meta)
    finally:
        await repo.aclose()


async def _run_action(
    action: ChatAction, refs, rows, itinerary_id, ctx, provider_name, trip, repo,
    poi_provider_factory, background, repo_factory, llm,
) -> dict:  # fmt: skip
    if action.op == "clear_day":
        day = action.day
        if day is None or not 1 <= day <= ctx.days:
            return _fail(action, None, "没找到这一天")
        ch, kept = _clear_day(rows, day)
        if not ch.deletes:
            msg = "这一天的安排都锁定了" if kept else "这一天本来就没有安排"
            return _fail(action, f"第 {day} 天", msg)
        await repo.delete_items(list(ch.deletes))
        return {"op": "clear_day", "day": day, "title": f"第 {day} 天", "ok": True,
                "_affected": list(ch.deletes)}  # fmt: skip

    target_ref = refs.get(action.ref or "")
    if target_ref is None:
        return _fail(action, None, "没找到要改的那一项")
    current = next((r for r in rows if r["id"] == target_ref["id"]), None)
    if current is None:  # 前面的操作已经把它删掉了（比如先清空了这一天）
        return _fail(action, target_ref["title"], "已经被删掉了")
    req = ReplanRequest(
        itinerary_id=itinerary_id,
        action=action.op,
        item_id=current["id"],
        start_time=action.start_time,
        constraints=ReplanConstraints(),
    )
    try:
        changes, new_poi = await _plan(
            req, itinerary_id, rows, ctx, provider_name, trip, repo, poi_provider_factory, _Timer()
        )
        item, affected = await _apply(repo, changes, rows, new_poi, ctx.city)
    except ReplanError as e:
        return _fail(action, current["title"], e.message)
    except (AgentError, PlanningError) as e:
        return _fail(action, current["title"], getattr(e, "message", None) or str(e))
    if new_poi is not None and item and "restaurant" not in new_poi.tags:
        background.add_task(_flag_new_poi, repo_factory, llm, item, new_poi, ctx.city)
    return {
        "op": action.op,
        "item_id": current["id"],
        "title": current["title"],
        "new_title": (item or {}).get("title") if action.op == "replace" else None,
        "ok": True,
        "_affected": affected,
    }


def _fail(action: ChatAction, title: str | None, message: str) -> dict:
    return {"op": action.op, "title": title, "ok": False, "message": message}


def _response(reply: str, results: list[dict], affected: list[str], meta: dict) -> dict:
    print(
        json.dumps({"severity": "INFO", "message": "itinerary_chat", **meta}, ensure_ascii=False),
        flush=True,
    )
    return {"reply": reply, "actions": results, "affected_item_ids": affected}
