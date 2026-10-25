"""Task 3.2：需购票 / 需预约标注。

高德和 Google 都不返回门票、预约信息（2026-10 实测），所以：
1. 先查 poi_cache：payload 里有 FLAGS_KEY 标记的 POI 已经判断过，直接用，不再问 LLM；
2. 剩下的用 LLM 一次批量判断（JSON mode），结果写回 poi_cache 的 payload；
3. LLM 不可用就保持 false（不标角标）。宁可漏标，不要误标。

结果直接写在 POI 自己的 needs_ticket / needs_reservation 字段上，所以 B 的
POI.model_validate(payload) 读出来就带着标记，榜单、replan insert 都不用额外处理。
FLAGS_KEY 只用来区分「判断过、确实不需要」和「还没判断过」。
"""

from __future__ import annotations

import json
import logging
from datetime import UTC, datetime
from typing import Protocol

from app.llm.prompts import get_prompt
from app.llm.router import LLMRouter, LLMUnavailable

log = logging.getLogger(__name__)

FLAGS_KEY = (
    "booking_flags"  # poi_cache.payload 里的标记：{"source": "llm", "model": ..., "at": ...}
)
FLAGS_TIMEOUT_S = 10.0
MAX_BATCH = 30  # 一次最多问这么多个，再多输出太长


class Flaggable(Protocol):
    provider: str
    poi_id: str
    name: str
    category: str
    needs_ticket: bool
    needs_reservation: bool


def cached_flags(payload: dict | None) -> tuple[bool, bool] | None:
    """poi_cache 里判断过的返回 (needs_ticket, needs_reservation)，没判断过返回 None。"""
    if not payload or FLAGS_KEY not in payload:  # 看键在不在，不看值（值可能是空 dict）
        return None
    return bool(payload.get("needs_ticket")), bool(payload.get("needs_reservation"))


def apply(poi: Flaggable, flags: tuple[bool, bool]) -> None:
    poi.needs_ticket, poi.needs_reservation = flags


async def infer_flags(
    llm: LLMRouter | None, pois: list[Flaggable], city: str
) -> tuple[dict[str, tuple[bool, bool]], dict]:
    """一次 LLM 调用批量判断。返回 ({poi_id: (ticket, reserve)}, meta)。失败返回空 dict。"""
    prompt = get_prompt("booking_flags")
    meta: dict = {"prompt": prompt.tag, "asked": 0, "answered": 0}
    pois = pois[:MAX_BATCH]
    if llm is None or not pois:
        return {}, meta
    # 用序号当 key，省得模型原样抄长长的 poi_id（同 format_output）
    payload = {
        "city": city,
        "items": [
            {"id": str(i), "name": p.name, "category": p.category}
            for i, p in enumerate(pois, start=1)
        ],
    }
    meta["asked"] = len(pois)
    try:
        result = await llm.complete_with_meta(
            [
                {"role": "system", "content": prompt.text},
                {"role": "user", "content": json.dumps(payload, ensure_ascii=False)},
            ],
            json_mode=True,
            max_tokens=40 + 24 * len(pois),
            timeout_s=FLAGS_TIMEOUT_S,
        )
    except LLMUnavailable as e:
        log.warning("booking_flags_llm_unavailable: %s", e)
        meta["error"] = "llm_unavailable"
        return {}, meta
    meta["model"] = result.model_returned or result.model_requested
    meta["latency_ms"] = result.latency_ms
    by_index = _parse(result.text)
    out = {p.poi_id: by_index[str(i)] for i, p in enumerate(pois, start=1) if str(i) in by_index}
    meta["answered"] = len(out)
    return out, meta


def flagged_payload(base_payload: dict, flags: tuple[bool, bool], model: str | None) -> dict:
    """把判断结果写进 poi_cache 的 payload（返回新 dict，不改原来的）。"""
    return {
        **base_payload,
        "needs_ticket": flags[0],
        "needs_reservation": flags[1],
        FLAGS_KEY: {"source": "llm", "model": model, "at": datetime.now(UTC).isoformat()},
    }


def _parse(text: str) -> dict[str, tuple[bool, bool]]:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`")
        cleaned = cleaned[cleaned.find("{") :]
    try:
        data = json.loads(cleaned)
    except json.JSONDecodeError:
        log.warning("booking_flags_bad_json")
        return {}
    flags = data.get("flags") if isinstance(data, dict) else None
    if not isinstance(flags, dict):
        return {}
    out = {}
    for k, v in flags.items():
        # 只认真正的布尔值：模型写成 "true" 字符串或漏字段，都当作「不确定」→ false
        if isinstance(v, dict):
            out[str(k)] = (v.get("ticket") is True, v.get("reserve") is True)
    return out


# ---- 和 poi_cache 一起用（生成行程 / replan / 榜单共用） --------------------------------


async def resolve_flags(repo, llm: LLMRouter | None, pois: list[Flaggable], city: str):
    """给 pois 填上标记（原地改）。返回 (meta, pending)：pending 是这次新问 LLM 得到的，
    交给 persist_flags 写回 poi_cache。任何一步失败都不抛异常，只是少标几个。"""
    meta: dict = {"cached": 0}
    cached_payloads: dict[tuple[str, str], dict] = {}
    by_provider: dict[str, list[str]] = {}
    for p in pois:
        by_provider.setdefault(p.provider, []).append(p.poi_id)
    try:
        for provider, ids in by_provider.items():
            found = await repo.get_cached_payloads(provider, list(dict.fromkeys(ids)))
            cached_payloads.update({(provider, pid): pl for pid, pl in found.items()})
    except Exception as e:  # noqa: BLE001
        log.warning("booking_flags_cache_read_failed: %s", type(e).__name__)

    unknown = []
    for p in pois:
        flags = cached_flags(cached_payloads.get((p.provider, p.poi_id)))
        if flags is None:
            unknown.append(p)
        else:
            apply(p, flags)
            meta["cached"] += 1

    inferred, llm_meta = await infer_flags(llm, unknown, city)
    meta.update(llm_meta)
    pending = []
    for p in unknown:
        if p.poi_id in inferred:
            apply(p, inferred[p.poi_id])
            pending.append((p, cached_payloads.get((p.provider, p.poi_id))))
    meta["pending"] = pending
    return meta


async def persist_flags(repo, meta: dict, city: str, expires_at: str) -> None:
    """把 resolve_flags 新判断的结果写回 poi_cache：已有的行改 payload，没有的插入。

    生成行程时要在 _cache_selected_pois 之前调：那边是 ignore-duplicates，
    先插了没标记的行，这里再插就被忽略了。
    """
    from app.graph.candidates import poi_cache_rows  # 避免循环 import

    model = meta.get("model")
    new_rows = []
    patches = []
    for p, existing in meta.get("pending", []):
        flags = (p.needs_ticket, p.needs_reservation)
        if existing is not None:
            patches.append((p, flagged_payload(existing, flags, model)))
        else:
            row = poi_cache_rows([p], city, expires_at)[0]
            row["payload"] = flagged_payload(row["payload"], flags, model)
            new_rows.append(row)
    try:
        for p, payload in patches:
            await repo.update_cached_payload(p.provider, p.poi_id, payload)
        if new_rows:
            await repo.cache_pois(new_rows)
    except Exception as e:  # noqa: BLE001
        log.warning("booking_flags_cache_write_failed: %s", type(e).__name__)


def public_meta(meta: dict) -> dict:
    """写进 agent_runs.node_timings 的版本（去掉 pending 里的对象）。"""
    return {k: v for k, v in meta.items() if k != "pending"}
