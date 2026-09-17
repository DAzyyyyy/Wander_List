# Wander List — Implementation Plans

## Phase 总览

| Phase | 目标 | 主要 Owner | 工期 |
|---|---|---|---|
| [0 — 契约冻结](phase-0-contracts.md) | schema + OpenAPI + mock server + Figma 低保真 | **全员** | 4–5 天 |
| [1 — Foundation](phase-1-foundation.md) | Supabase + Auth + iOS 壳 + Cloud Run + CI | A / B | 4 天 |
| [2 — 生成主链路](phase-2-generation.md) | 输入 → Provider 取数 → Agent 生成 → 出卡片 | B / C / A | 8 天 |
| [3 — 行程体验](phase-3-itinerary-experience.md) | 卡片、地图、一键修改、日历、榜单 | A / C | 6 天 |
| [4 — 比价与跳转](phase-4-price-compare.md) | 机票/酒店比价、deep link 支付 | B / D | 5 天 |
| [5 — AA 分账](phase-5-aa-settlement.md) | 成员、每日提醒手动记账、全员确认、最少转账、scheme 跳转 | D | 8 天 |
| [6 — 评估与答辩](phase-6-eval-demo.md) | 评估集跑分、性能、demo 视频、PPT | 全员 | 5 天 |

**总计约 6 周**（可并行，不是串行相加）。按你们比赛 deadline 往前压。

## 依赖图
```
Phase 0（全员，不并行，必须先做完）
    ├── Phase 1 ──┬── Phase 2 ──┬── Phase 3
    │             │             └── Phase 4   ← B 的 Provider 完成后即可开始
    │             └── Phase 5              ← D 全程独立，只依赖 Phase 1 的 auth
    └───────────────────────────────── Phase 6（最后一周，全员）
```
关键：**D 的分账线从 Phase 1 之后就可以全程独立推进**，不要等行程生成。这是四人并行的最大保证。

## 分工总表

| | A | B | C | D |
|---|---|---|---|---|
| 角色 | iOS 主程 | 后端 + 数据源 | Agent | 记账分账 + iOS 副程 |
| 主战场 | `ios/` 全部 `Core/` + 2/3 页面 | `backend/` + `supabase/migrations/` | `agent/` | `supabase/functions/` + `ios/Features/{Expenses,Members,PriceCompare}` |
| 交付物 | TestFlight 包、组件库 | OpenAPI + mock server + Provider 层 | Agent 容器镜像 + 评估报告 | 分账端到端 demo + 算法测试 |
| 答辩讲 | 产品演示 | Provider Adapter 双市场 | LangGraph 约束求解 | 最少转账算法 |

## 分支约定
```
main            ← 永远可部署
feature/p0-*    ← Phase 0
feature/p1-*    …
```
每个 task 标题后面括号里就是建议分支名。

**PR 规矩（四个人一定要守，不然最后一周必炸）：**
1. 一个 task 一个 PR，超过 400 行拆开
2. 改 `openapi.yaml` 或 `supabase/migrations/` 的 PR 必须 @ 全组
3. 任何人不直接 push `main`
4. PR 描述里写：改了什么 / 怎么验证 / 有没有动别人的文件

## 每周固定节奏
- **周一 30 分钟**：各自说上周做完什么、这周做什么、被谁卡住
- **周四联调 1 小时**：把各自分支合到 `integration` 分支跑一遍主链路
- 卡住超过半天就在群里喊，不要自己憋

## 现在这次 meeting 的议程（30 分钟）
1. 确认 A/B/C/D 四个角色认领（5 分钟）
2. 过一遍 [design/README.md](../design/README.md) 的三个架构决策，有异议现在提，之后不再改（10 分钟）
3. 分配 Phase 0 的四个任务，定死周五交付时间（10 分钟）
4. 建仓库、拉分支、开 Notion 板、约周四联调时间（5 分钟）

**散会前必须完成的三件事：** repo 建好并全员有权限 / 各家 API key 谁去申请分配到人 / 下次联调时间定死。
