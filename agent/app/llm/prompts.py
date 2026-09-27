"""Prompt 版本管理。

目录约定：app/prompts/<name>/v<N>.md。不指定版本时取最大版本号。
每次调用都把 (name, version) 记下来写进 agent_runs，eval 才能对比
"改 prompt 前 / 改 prompt 后"——版本号就是 before/after 的锚点。
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

PROMPTS_DIR = Path(__file__).resolve().parent.parent / "prompts"
_VERSION_RE = re.compile(r"^v(\d+)\.md$")


@dataclass(frozen=True)
class Prompt:
    name: str
    version: int
    text: str

    @property
    def tag(self) -> str:
        return f"{self.name}@v{self.version}"


def available_versions(name: str) -> list[int]:
    folder = PROMPTS_DIR / name
    if not folder.is_dir():
        return []
    versions = []
    for f in folder.iterdir():
        m = _VERSION_RE.match(f.name)
        if m:
            versions.append(int(m.group(1)))
    return sorted(versions)


def get_prompt(name: str, version: int | None = None) -> Prompt:
    versions = available_versions(name)
    if not versions:
        raise FileNotFoundError(f"no prompt versions for {name!r} in {PROMPTS_DIR}")
    v = versions[-1] if version is None else version
    if v not in versions:
        raise FileNotFoundError(f"{name} v{v} not found; available: {versions}")
    text = (PROMPTS_DIR / name / f"v{v}.md").read_text(encoding="utf-8")
    return Prompt(name=name, version=v, text=text.strip())
