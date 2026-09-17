# Wander List — 后端架构

## 服务拓扑
```
┌────────────┐   Supabase Swift SDK (Auth + Realtime + PostgREST)
│  iOS App   │───────────────────────────────────────────┐
└─────┬──────┘                                           │
      │ HTTPS + Supabase JWT                             ▼
      │                                          ┌────────────────┐
      ├──────────────────────────────────────────│   Supabase     │
      │                                          │  Postgres/Auth │
      ▼                                          │ Storage/Realtime│
┌──────────────────────────┐  service_role       │ Edge Functions  │
│  Agent Service           │────────────────────>└────────────────┘
│  FastAPI + LangGraph     │
│  Cloud Run (asia-east1)  │──> Provider Adapter ──> 高德 / Google Places
└───────────┬──────────────┘                      Amadeus / 携程联盟
            │                                     LLM: 混元 / 千问 / DeepSeek
            ▼
      Memorystore (Redis)  ← POI / 报价热缓存
```

## 各组件职责边界（照这个分，不要越界）

| 组件 | 负责 | 不负责 |
|---|---|---|
| Supabase Postgres | 所有持久化、RLS、Realtime 广播 | 任何外部 API 调用 |
| Supabase Edge Function | 分账计算、邀请码、轻量 webhook | LLM 调用、Provider 调用 |
| Agent Service (FastAPI) | LangGraph 编排、Provider 聚合、LLM 路由 | 用户鉴权体系（只验签） |
| iOS | 展示、本地缓存、日历导出、deep link 跳转 | 任何密钥 |

## 部署
- **Agent Service**：Cloud Run，region `asia-east1`（台湾）。国内延迟 60–120ms，可接受；`asia-northeast1`（东京）作备选。`min-instances=1`，**演示前一定要设**，否则冷启动 8s+ 直接毁掉 demo。
- **Edge Functions**：Supabase 自带部署，`supabase functions deploy`
- **CI/CD**：GitHub Actions。push 到 `main` → build Docker → deploy Cloud Run；PR 只跑测试
- **Secrets**：GCP Secret Manager（高德 key、Google key、Amadeus、各家 LLM key、`SUPABASE_SERVICE_ROLE_KEY`、`SUPABASE_JWT_SECRET`）。`.env` 只在本地，`.env.example` 进 repo

## Monorepo 结构
```
wanderlist/
├── ios/                 # A、D
│   └── WanderList.xcodeproj
├── agent/               # C
│   ├── app/graph/       # LangGraph 节点
│   ├── app/llm/         # 模型路由
│   ├── app/api/
│   └── evals/           # 20 个测试用例
├── backend/             # B
│   ├── providers/       # Adapter 实现
│   ├── app/api/
│   └── mock/            # mock server，第一周就要给 A、D
├── supabase/
│   ├── migrations/      # 001_extensions … 006_realtime
│   └── functions/       # settle/, invite/  ← D
├── docs/design/         # 本目录
└── openapi.yaml         # 契约单一来源
```
> `agent/` 和 `backend/` 都是 Python FastAPI，可以跑在同一个 Cloud Run 服务里（两个 router），也可以拆两个服务。**比赛周期短，建议先合成一个服务两个 router**，省一半 CI 和部署时间。

## 缓存策略
| 数据 | TTL | 存哪 |
|---|---|---|
| POI（景点/餐厅） | 7 天 | `poi_cache` 表 + Redis 热层 |
| 榜单 | 24 小时 | Redis |
| 机票 / 火车报价 | 30 分钟 | `price_quotes` |
| 酒店报价 | 30 分钟 | `price_quotes` |
| LLM 生成结果 | 不缓存 | — |

**演示预热**：demo 前把 4 个目标城市（北京、成都、东京、巴黎）的 POI 全部灌进 `poi_cache`，现场即使断网也能生成。这条写进 Phase 6 的 checklist。

## 错误响应格式（全服务统一）
```json
{ "error": { "code": "PROVIDER_TIMEOUT", "message": "高德 POI 搜索超时", "retriable": true } }
```
错误码清单维护在 `openapi.yaml` 的 `components.schemas.ErrorCode` 枚举里，iOS 端按 code 做文案映射，不解析 message。

## 可观测性
- 每次 Agent 调用写一行 `agent_runs`（模型、prompt 版本、各节点耗时、成败）
- Cloud Run 结构化日志带 `trip_id` / `run_id`，方便联调时对照
- 答辩要展示的两个数字：**生成成功率** 和 **P50 / P95 端到端延迟**，都从 `agent_runs` 直接出图
