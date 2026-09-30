"""agent/providers 必须和 backend/providers 完全一致（B 维护源码，agent 用同步副本）。"""

from pathlib import Path

import pytest

AGENT = Path(__file__).resolve().parents[1]
SRC = AGENT.parent / "backend" / "providers"
DST = AGENT / "providers"


def _files(d: Path) -> dict[str, bytes]:
    return {str(p.relative_to(d)): p.read_bytes() for p in d.rglob("*.py")}


def test_vendored_providers_match_backend():
    if not SRC.exists():
        pytest.skip("backend/providers 不在当前检出里")
    src, dst = _files(SRC), _files(DST)
    diff = sorted(k for k in src.keys() | dst.keys() if src.get(k) != dst.get(k))
    assert not diff, f"agent/providers 与 backend/providers 不一致: {diff}，运行 scripts/sync_providers.sh"
