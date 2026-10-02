#!/usr/bin/env bash
# 把 backend/providers 复制到 agent/providers。agent 是独立的 Cloud Run 服务，
# 构建时拿不到 backend 目录，所以用一份同步的副本。
# 改了 backend/providers 之后跑一次；agent 的 test_providers_in_sync 会检查两边是否一致。
set -euo pipefail
cd "$(dirname "$0")/.."
rsync -a --delete --exclude '__pycache__' backend/providers/ agent/providers/
echo "synced backend/providers -> agent/providers"
