# Wander List

支付宝 × 腾讯 AI Agent 创意大赛参赛作品。一个懂你旅行节奏的行程 Agent，帮你把行程排好、把钱算清。

## 核心功能

- **Agent 行程生成** —— LLM 只负责语义理解和兜底判断，开合时间、通勤时长、预算这些硬约束交给确定性代码求解，不是让 LLM 写一段行程文案。
- **一键修改单个景点** —— 换掉某个点位后只重排受影响的时段，其余安排保持不动。
- **国内外双市场比价** —— Provider Adapter 层统一抹平国内/海外数据源差异，机票酒店同屏比价并 deep link 跳转支付。
- **同行 AA 结算** —— 手动记账 + 全员确认，用最少转账次数算法把多人账目压成尽量少的几笔转账。

## 四人分工

| | A | B | C | D |
|---|---|---|---|---|
| 角色 | iOS 主程 | 后端 + 数据源 | Agent | 记账分账 + iOS 副程 |
| 主战场 | `ios/` 全部 `Core/` + 2/3 页面 | `backend/` + `supabase/migrations/` | `agent/` | `supabase/functions/` + `ios/Features/{Expenses,Members,PriceCompare}` |
| 交付物 | TestFlight 包、组件库 | OpenAPI + mock server + Provider 层 | Agent 容器镜像 + 评估报告 | 分账端到端 demo + 算法测试 |
| 答辩讲 | 产品演示 | Provider Adapter 双市场 | LangGraph 约束求解 | 最少转账算法 |

## 四个目录怎么本地跑

克隆仓库后，每个人只需要跑自己负责的那个目录，不用装全部依赖。

| 目录 | 负责人 | 本地跑 hello world |
|---|---|---|
| [`ios/`](ios/README.md) | A | Xcode 16+ 打开 `WanderList.xcodeproj`，选 iOS 17+ 模拟器 `Cmd+R` |
| [`backend/`](backend/README.md) | B | `cd backend && pip install -e . && uvicorn app.main:app --reload --port 8000` |
| [`agent/`](agent/README.md) | C | `cd agent && pip install -e . && uvicorn app.main:app --reload --port 8001` |
| `supabase/migrations/` | B | 只有 B 本地跑 `supabase db reset`，其余人不用装 CLI（见 Task 0.2） |

`backend` 和 `agent` 都是 FastAPI，各自 `.env.example` 复制成 `.env` 填 Supabase 值即可，两个服务本地用不同端口互不冲突。各目录的 README 有完整步骤和验收命令。

## 技术栈

| 层 | 选型 |
|---|---|
| 客户端 | SwiftUI + Swift Concurrency、`@Observable` ViewModel（iOS 17+）、MapKit、EventKit |
| 数据 / 认证 | Supabase（PostgreSQL + RLS + Auth + Realtime，Singapore region）、Edge Functions |
| 后端 | FastAPI，Agent 用 LangGraph |
| 部署 | Google Cloud Run |

## 文档导航

### `docs/design/` —— 设计文档（改接口和 schema 前先看这里）

| 文件 | 内容 |
|---|---|
| [design/README.md](docs/design/README.md) | 产品边界、三个核心架构决策 |
| [design/agent/agent-design.md](docs/design/agent/agent-design.md) | LangGraph 工作流、约束求解怎么拆 |
| [design/backend/architecture.md](docs/design/backend/architecture.md) | 服务拓扑，谁调谁 |
| [design/backend/api.md](docs/design/backend/api.md) | REST 接口契约（第一周冻结） |
| [design/backend/providers.md](docs/design/backend/providers.md) | Provider Adapter 层，双市场数据源 |
| [design/database/schema.md](docs/design/database/schema.md) | PostgreSQL 表结构、金额一律整数分 |
| [design/database/security-rules.md](docs/design/database/security-rules.md) | RLS 策略，一切以 trip 成员身份为准 |
| [design/auth/authentication.md](docs/design/auth/authentication.md) | Supabase Auth 选型与登录流程 |
| [design/client/ios-architecture.md](docs/design/client/ios-architecture.md) | iOS 分层、目录约定 |
| [design/client/screens.md](docs/design/client/screens.md) | 页面清单与交互规格，含 Owner |

### `docs/implementation_plans/` —— 七个 Phase 的任务拆解

| Phase | 目标 | Owner |
|---|---|---|
| [0 — 契约冻结](docs/implementation_plans/phase-0-contracts.md) | schema + OpenAPI + mock server + Figma 低保真 | 全员 |
| [1 — Foundation](docs/implementation_plans/phase-1-foundation.md) | Supabase + Auth + iOS 壳 + Cloud Run + CI | A / B |
| [2 — 生成主链路](docs/implementation_plans/phase-2-generation.md) | 输入 → Provider 取数 → Agent 生成 → 出卡片 | B / C / A |
| [3 — 行程体验](docs/implementation_plans/phase-3-itinerary-experience.md) | 卡片、地图、一键修改、日历、榜单 | A / C |
| [4 — 比价与跳转](docs/implementation_plans/phase-4-price-compare.md) | 机票/酒店比价、deep link 支付 | B / D |
| [5 — AA 分账](docs/implementation_plans/phase-5-aa-settlement.md) | 记账、全员确认、最少转账、scheme 跳转 | D |
| [6 — 评估与答辩](docs/implementation_plans/phase-6-eval-demo.md) | 评估集跑分、性能、demo 视频、PPT | 全员 |

## 新人从哪开始

1. 先读 [docs/implementation_plans/README.md](docs/implementation_plans/README.md) 的**分工总表**和依赖图，搞清楚自己是 A/B/C/D 里的哪一个、会被谁卡住。
2. 再读自己负责的那个 phase 文档，按里面的 task 顺序开分支干活。
3. 顺手看一眼 [docs/design/README.md](docs/design/README.md) 的架构决策，这三条已经定死，有异议在群里提，不要自己改。

分支和 PR 规矩（改 `openapi.yaml` 或 `supabase/migrations/` 必须 @ 全组、任何人不直接 push `main`）写在 [implementation_plans/README.md](docs/implementation_plans/README.md) 里，开工前过一遍。
