"""Task 2.7 parse_intent：用户的补充说明（自由文本）→ 结构化偏好，叠加到 profile 上。

输入来自 A 建 trip 页面的「还有什么想说的」（比如「想多吃几顿火锅，不想爬山，带着老人」），
生成请求里的 note 字段带过来。

- 有 LLM：JSON mode，输出必须通过 Pydantic 校验；不通过重试 1 次
- LLM 不可用 / 两次都不合法：规则解析（关键词表），demo 断掉 LLM 时照样生效
- 只解析后面真用得上的字段：节奏、兴趣、每天起止时间、要避开的、想吃的

产出只是「调整过的 profile」+ 两组关键词，排期、replan 的代码都不用改。
"""

from __future__ import annotations

import json
import logging
import re
from typing import Literal

from pydantic import BaseModel, Field, ValidationError, field_validator

from app.graph.candidates import INTEREST_VOCAB
from app.llm.prompts import get_prompt
from app.llm.router import LLMRouter, LLMUnavailable

log = logging.getLogger(__name__)

NOTE_MAX = 200  # 和 A 表单的 NOTE_MAX 一致；更长的截断
INTENT_TIMEOUT_S = 8.0
_HHMM = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
SINGLE_CHAR_OK = {"山", "寺", "庙"}


class Intent(BaseModel):
    pace: Literal["chill", "balanced", "packed"] | None = None
    add_interests: list[str] = Field(default_factory=list)
    daily_start: str | None = None
    daily_end: str | None = None
    avoid_keywords: list[str] = Field(default_factory=list, max_length=3)
    food_keywords: list[str] = Field(default_factory=list, max_length=3)

    @field_validator("add_interests")
    @classmethod
    def _known_interests(cls, v: list[str]) -> list[str]:
        return [i for i in dict.fromkeys(v) if i in INTEREST_VOCAB]  # 词表外的直接丢

    @field_validator("daily_start", "daily_end")
    @classmethod
    def _hhmm(cls, v: str | None) -> str | None:
        if v is not None and not _HHMM.match(v):
            raise ValueError("要 HH:MM")
        return v

    @field_validator("avoid_keywords", "food_keywords")
    @classmethod
    def _short_words(cls, v: list[str]) -> list[str]:
        # 单字太宽，只放行几个常见又不会误伤的（「不想爬山」→ 山，「不想去寺庙」→ 寺 / 庙）
        words = [w.strip() for w in v if isinstance(w, str) and w.strip()]
        return [w for w in words if len(w) <= 4 and (len(w) >= 2 or w in SINGLE_CHAR_OK)]

    def is_empty(self) -> bool:
        return self == Intent()


# ---- 规则解析（LLM 不可用时） --------------------------------------------------------

_CHILL = (
    "老人",
    "长辈",
    "爸妈",
    "父母",
    "小孩",
    "孩子",
    "宝宝",
    "不想太累",
    "轻松",
    "慢慢",
    "休闲",
)
_PACKED = ("特种兵", "多去几个", "紧凑", "多逛")
_LATE_START = ("不想早起", "睡懒觉", "晚点出门", "睡到自然醒")
_EARLY_END = ("早点回", "不想太晚")
_INTEREST_WORDS = {
    "history": ("历史", "博物馆", "古迹", "文化"),
    "nature": ("自然", "风景", "公园", "看山", "看海"),
    "food": ("美食", "好吃", "吃吃", "小吃"),
    "shopping": ("购物", "逛街", "买"),
    "art": ("艺术", "美术馆", "展览", "看展"),
    "nightlife": ("夜景", "酒吧", "夜生活"),
    "sunrise": ("日出", "看日出"),
}
_AVOID = {
    "爬山": "山",
    "登山": "山",
    "博物馆": "博物馆",
    "寺": "寺",
    "庙": "庙",
    "动物园": "动物园",
}
_FOODS = (
    "火锅",
    "串串",
    "烤鸭",
    "烧烤",
    "小龙虾",
    "海鲜",
    "拉面",
    "寿司",
    "烤肉",
    "川菜",
    "粤菜",
    "面馆",
)


def parse_rules(note: str) -> Intent:
    text = note or ""
    negated = re.findall(r"(?:不想|不要|别|不去|不爱|讨厌)([^，,。；;！!\s]{1,6})", text)
    neg_text = " ".join(negated)
    pace = None
    if any(w in text for w in _CHILL):
        pace = "chill"
    elif any(w in text for w in _PACKED):
        pace = "packed"
    interests = [
        k
        for k, words in _INTEREST_WORDS.items()
        if any(w in text and w not in neg_text for w in words)
    ]
    avoid = [v for k, v in _AVOID.items() if k in neg_text]
    foods = [f for f in _FOODS if f in text and f not in neg_text]
    return Intent(
        pace=pace,
        add_interests=interests,
        daily_start="10:00" if any(w in text for w in _LATE_START) else None,
        daily_end="18:00" if any(w in text for w in _EARLY_END) else None,
        avoid_keywords=list(dict.fromkeys(avoid))[:3],
        food_keywords=foods[:3],
    )


# ---- 对外 ---------------------------------------------------------------------------


async def parse_intent(llm: LLMRouter | None, note: str | None) -> tuple[Intent, dict]:
    note = (note or "").strip()[:NOTE_MAX]
    if not note:
        return Intent(), {"source": "none"}
    prompt = get_prompt("parse_intent")
    meta: dict = {"prompt": prompt.tag, "note_chars": len(note)}
    if llm is not None:
        payload = json.dumps({"note": note, "interest_vocab": INTEREST_VOCAB}, ensure_ascii=False)
        for attempt in (1, 2):  # 不合法重试 1 次
            try:
                result = await llm.complete_with_meta(
                    [
                        {"role": "system", "content": prompt.text},
                        {"role": "user", "content": payload},
                    ],
                    json_mode=True,
                    max_tokens=256,
                    timeout_s=INTENT_TIMEOUT_S,
                )
            except LLMUnavailable as e:
                log.warning("parse_intent_llm_unavailable: %s", e)
                meta["error"] = "llm_unavailable"
                break
            try:
                intent = Intent.model_validate(_loads(result.text))
            except (ValueError, TypeError, ValidationError):
                log.warning("parse_intent_invalid attempt=%s", attempt)
                meta["invalid_attempts"] = attempt
                continue
            meta.update(source="llm", model=result.model_returned or result.model_requested)
            return intent, meta
    meta["source"] = "rules"
    return parse_rules(note), meta


def _loads(text: str) -> dict:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`")
        cleaned = cleaned[cleaned.find("{") :]
    data = json.loads(cleaned)
    if not isinstance(data, dict):
        raise TypeError("不是 JSON 对象")
    return data


def apply_to_profile(profile: dict | None, intent: Intent) -> dict:
    """把意图叠加到 profile 上（返回新 dict）。trip_to_ctx 照常读这个 profile。"""
    out = dict(profile or {})
    if intent.pace:
        out["pace"] = intent.pace
    if intent.add_interests:
        out["interests"] = list(
            dict.fromkeys([*(out.get("interests") or []), *intent.add_interests])
        )
    # 备注里说的时间是对这次行程说的，profile 里工作日 / 周末的默认时间（设了的话）也一起改
    if intent.daily_start:
        out["daily_start"] = intent.daily_start
        for key in ("weekday_start", "weekend_start"):
            if out.get(key):
                out[key] = intent.daily_start
    if intent.daily_end:
        out["daily_end"] = intent.daily_end
        for key in ("weekday_end", "weekend_end"):
            if out.get(key):
                out[key] = intent.daily_end
    return out


def drop_avoided(candidates: list, intent: Intent, keep_at_least: int) -> tuple[list, int]:
    """去掉名字里带「不想去」关键词的候选。去完不够排满就不去（宁可不满足这条，也要排得出来）。"""
    if not intent.avoid_keywords:
        return candidates, 0
    kept = [p for p in candidates if not any(w in p.name for w in intent.avoid_keywords)]
    if len(kept) < keep_at_least:
        return candidates, 0
    return kept, len(candidates) - len(kept)
