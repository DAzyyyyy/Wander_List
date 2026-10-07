"""三层 LLM 路由：primary → fallback → backup。

三家（混元 TokenHub / 通义千问 / DeepSeek）都是 OpenAI-compatible 接口，
切换只改 base_url + model。任何一层超时、报错、或返回空内容都会降级到下一层；
三层全挂抛 LLMUnavailable，由调用方走规则 / 模板兜底（行程照样能生成）。
"""

from __future__ import annotations

import logging
import os
import time
from dataclasses import dataclass, field

import httpx

log = logging.getLogger(__name__)

DEFAULT_TIMEOUT_S = 8.0

# TokenHub 上的混元（hy3 / hy4-preview）默认开深度思考，max_tokens 会全花在
# reasoning_content 上、content 为空。我们的 LLM 节点只做短文本（理由、意图解析），
# 不需要思考，显式关掉。这个字段只对 TokenHub 有效，所以只挂在混元那一层。
HUNYUAN_EXTRA_BODY: dict = {"thinking": {"type": "disabled"}}


class LLMUnavailable(Exception):
    """三层模型全部失败。"""


class TierError(Exception):
    """单层调用失败（超时、HTTP 错误、响应格式不对、内容为空）。"""


@dataclass(frozen=True)
class Tier:
    name: str  # primary | fallback | backup
    provider: str  # hunyuan | qwen | deepseek
    base_url: str
    model: str
    api_key: str | None
    # 厂商私有参数，原样合并进请求体（不能覆盖 model / messages 等标准字段）。
    extra_body: dict = field(default_factory=dict)


@dataclass
class LLMResult:
    text: str
    tier: str
    provider: str
    model_requested: str
    # 厂商实际返回的模型名。别名（deepseek-chat）可能被悄悄指向别的底层模型，
    # eval 必须记录这个字段，否则 before/after 对比不可复现。
    model_returned: str | None
    latency_ms: int
    usage: dict = field(default_factory=dict)
    failed_tiers: list[str] = field(default_factory=list)


def tiers_from_env() -> list[Tier]:
    """从环境变量读三层配置。模型名可通过 *_MODEL 覆盖，便于换模型跑 eval。"""
    return [
        Tier(
            name="primary",
            provider="hunyuan",
            base_url=os.getenv("HUNYUAN_BASE_URL", "https://tokenhub.tencentmaas.com/v1"),
            # hy3：TokenHub 上混元唯一的文本正式版。关思考后单句理由 ~2.7s，
            # 同条件下 hy4-preview ~3.9s 且是 preview（2026-10-04 实测）。
            model=os.getenv("HUNYUAN_MODEL", "hy3"),
            api_key=os.getenv("HUNYUAN_API_KEY"),
            extra_body=HUNYUAN_EXTRA_BODY,
        ),
        Tier(
            name="fallback",
            provider="qwen",
            base_url=os.getenv(
                "DASHSCOPE_BASE_URL",
                "https://dashscope.aliyuncs.com/compatible-mode/v1",
            ),
            model=os.getenv("QWEN_MODEL", "qwen-plus"),
            api_key=os.getenv("DASHSCOPE_API_KEY"),
        ),
        Tier(
            name="backup",
            provider="deepseek",
            base_url=os.getenv("DEEPSEEK_BASE_URL", "https://api.deepseek.com/v1"),
            model=os.getenv("DEEPSEEK_MODEL", "deepseek-chat"),
            api_key=os.getenv("DEEPSEEK_API_KEY"),
        ),
    ]


class LLMRouter:
    def __init__(
        self,
        tiers: list[Tier] | None = None,
        *,
        timeout_s: float = DEFAULT_TIMEOUT_S,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self.tiers = tiers if tiers is not None else tiers_from_env()
        self.timeout_s = timeout_s
        self._client = client

    async def complete(self, messages: list[dict], *, json_mode: bool = False, **kwargs) -> str:
        """和设计文档签名一致：只返回文本。"""
        result = await self.complete_with_meta(messages, json_mode=json_mode, **kwargs)
        return result.text

    async def complete_with_meta(
        self,
        messages: list[dict],
        *,
        json_mode: bool = False,
        max_tokens: int = 512,
        temperature: float = 0.3,
        timeout_s: float | None = None,
    ) -> LLMResult:
        """返回文本 + 元数据（哪一层、实际模型、延迟、token 用量），给 eval 记录用。

        timeout_s 可以按调用覆盖：长输出的节点（format_output）需要比默认 8 秒更宽的预算。
        """
        failed: list[str] = []
        for tier in self.tiers:
            if not tier.api_key:
                log.warning("llm_tier_skipped: tier=%s reason=no_api_key", tier.name)
                failed.append(f"{tier.name}:no_key")
                continue
            try:
                result = await self._call(
                    tier,
                    messages,
                    json_mode,
                    max_tokens,
                    temperature,
                    timeout_s or self.timeout_s,
                )
                result.failed_tiers = failed
                return result
            except TierError as e:
                log.warning("llm_tier_failed: tier=%s err=%s", tier.name, e)
                failed.append(f"{tier.name}:{e}")
        raise LLMUnavailable("; ".join(failed))

    async def _call(
        self,
        tier: Tier,
        messages: list[dict],
        json_mode: bool,
        max_tokens: int,
        temperature: float,
        timeout_s: float,
    ) -> LLMResult:
        # extra_body 先放，标准字段后写，保证厂商参数不会意外覆盖 model / messages。
        payload: dict = {
            **tier.extra_body,
            "model": tier.model,
            "messages": messages,
            "max_tokens": max_tokens,
            "temperature": temperature,
        }
        if json_mode:
            payload["response_format"] = {"type": "json_object"}

        url = tier.base_url.rstrip("/") + "/chat/completions"
        headers = {"Authorization": f"Bearer {tier.api_key}"}
        started = time.perf_counter()

        client = self._client or httpx.AsyncClient()
        try:
            resp = await client.post(url, json=payload, headers=headers, timeout=timeout_s)
        except httpx.TimeoutException as e:
            raise TierError("timeout") from e
        except httpx.HTTPError as e:
            raise TierError(f"http_error:{type(e).__name__}") from e
        finally:
            if self._client is None:
                await client.aclose()

        latency_ms = int((time.perf_counter() - started) * 1000)
        if resp.status_code != 200:
            raise TierError(f"status_{resp.status_code}")

        try:
            data = resp.json()
            message = data["choices"][0]["message"]
        except (ValueError, KeyError, IndexError) as e:
            raise TierError("bad_response_shape") from e

        text = (message.get("content") or "").strip()
        if not text:
            # 推理模型在 max_tokens 不够时 content 为空、全在 reasoning_content 里。
            # 空文本对调用方没用，按失败处理并降级。
            raise TierError("empty_content")

        return LLMResult(
            text=text,
            tier=tier.name,
            provider=tier.provider,
            model_requested=tier.model,
            model_returned=data.get("model"),
            latency_ms=latency_ms,
            usage=data.get("usage") or {},
        )
