#!/usr/bin/env bash
# Task 0.3：起 Prism mock，对着仓库根目录的 openapi.yaml（契约单一来源，不在这里复制一份）
set -euo pipefail
cd "$(dirname "$0")/../.."
npx --yes @stoplight/prism-cli mock openapi.yaml -p 4010 --host 0.0.0.0
