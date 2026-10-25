"""format_output：给每个景点写一句推荐理由（≤ 30 字）。

LLM 只做"表达"，不做"决策"：排期结果已经定死，这里只负责把它说得像人话。
- 有 LLM：一次调用批量生成全部理由（JSON mode），省延迟省 token
- LLM 不可用 / 返回格式不对 / 某条超长：该条回退到模板
字数上限在代码里强制检查，不信任模型自己数字。
"""

from __future__ import annotations

import json
import logging

from app.graph.models import Plan, PlannedItem
from app.llm.prompts import get_prompt
from app.llm.router import LLMRouter, LLMUnavailable

log = logging.getLogger(__name__)

MAX_REASON_CHARS = 30
# 长输出节点的单层超时。千问生成 ~250 token 要 7 秒左右，默认 8 秒太紧。
FORMAT_TIMEOUT_S = 12.0

CATEGORY_LABEL = {"attraction": "景点", "shopping": "街区", "restaurant": "餐厅"}


def template_reason(item: PlannedItem) -> str:
    """模板兜底。三层 LLM 全挂时行程照样能出。"""
    p = item.poi
    parts = []
    if p.rating is not None:
        parts.append(f"评分{p.rating:.1f}的热门{CATEGORY_LABEL.get(p.category, '去处')}")
    else:
        parts.append(f"本地人常去的{CATEGORY_LABEL.get(p.category, '去处')}")
    parts.append(f"建议游玩约{p.duration_min}分钟")
    # 不写「需提前预约」：预约由 booking_flags 并发判断、单独显示角标，这里拿到的可能还是默认值
    return clip("，".join(parts))


def clip(text: str) -> str:
    text = text.strip().strip("。")
    return text if len(text) <= MAX_REASON_CHARS else text[:MAX_REASON_CHARS]


def _llm_payload(items: list[PlannedItem], plan: Plan) -> str:
    """用序号 "1".."n" 代替 poi_id 作为 key：poi_id 很长，
    模型要在输出里原样抄一遍，白白多出几十个 token 和几秒延迟。"""
    rows = []
    for idx, it in enumerate(items, start=1):
        p = it.poi
        rows.append(
            {
                "id": str(idx),
                "name": p.name,
                "category": p.category,
                "rating": p.rating,
                "duration_min": p.duration_min,
                # 不传 needs_reservation：它和这一步并发判断，这时还是默认的 false，
                # 传进去模型就会写「不需预约」，和卡片上的 📅 角标打架（10-24 线上实测）
                "position": f"第{it.day_index + 1}天第{it.order + 1}站",
            }
        )
    return json.dumps({"city": plan.ctx.city, "items": rows}, ensure_ascii=False)


async def format_output(plan: Plan, llm: LLMRouter | None = None) -> Plan:
    items = [it for dp in plan.days for it in dp.items]
    reasons: dict[str, str] = {}
    prompt = get_prompt("format_reason")
    plan.meta["prompt"] = prompt.tag

    if llm is not None and items:
        try:
            result = await llm.complete_with_meta(
                [
                    {"role": "system", "content": prompt.text},
                    {"role": "user", "content": _llm_payload(items, plan)},
                ],
                json_mode=True,
                max_tokens=1024,
                timeout_s=FORMAT_TIMEOUT_S,
            )
            plan.meta["llm"] = {
                "tier": result.tier,
                "provider": result.provider,
                "model_requested": result.model_requested,
                "model_returned": result.model_returned,
                "latency_ms": result.latency_ms,
                "usage": result.usage,
                "failed_tiers": result.failed_tiers,
            }
            by_index = _parse_reasons(result.text)
            reasons = {
                it.poi.poi_id: by_index[str(i)]
                for i, it in enumerate(items, start=1)
                if str(i) in by_index
            }
        except LLMUnavailable as e:
            log.warning("format_output_llm_unavailable: %s", e)
            plan.meta["llm"] = {"tier": None, "error": str(e)}

    over_limit = 0
    for it in items:
        r = reasons.get(it.poi.poi_id)
        if r and len(r.strip().strip("。")) <= MAX_REASON_CHARS:
            it.reason, it.reason_source = r.strip().strip("。"), "llm"
        else:
            if r:
                over_limit += 1
            it.reason, it.reason_source = template_reason(it), "template"

    llm_count = sum(1 for it in items if it.reason_source == "llm")
    plan.meta["reasons"] = {
        "llm": llm_count,
        "template": len(items) - llm_count,
        "llm_over_limit": over_limit,  # eval 指标：格式合规率
    }
    return plan


def _parse_reasons(text: str) -> dict[str, str]:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`")
        cleaned = cleaned[cleaned.find("{") :]
    try:
        data = json.loads(cleaned)
    except json.JSONDecodeError:
        log.warning("format_output_bad_json")
        return {}
    reasons = data.get("reasons") if isinstance(data, dict) else None
    if not isinstance(reasons, dict):
        return {}
    return {str(k): str(v) for k, v in reasons.items() if isinstance(v, str)}
