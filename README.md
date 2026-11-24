<p align="center">
  <img src="docs/assets/banner.svg" alt="Wander List — 懂你旅行节奏的 AI 行程 Agent" width="100%">
</p>

<p align="center">
  <b>中文</b> · <a href="README.en.md">English</a>
</p>

<p align="center">
  <img alt="iOS" src="https://img.shields.io/badge/iOS-Expo%20SDK%2058-5B6F80?style=flat-square&logo=apple&logoColor=white">
  <img alt="Agent" src="https://img.shields.io/badge/Agent-LangGraph-5B6F80?style=flat-square">
  <img alt="LLM" src="https://img.shields.io/badge/LLM-%E6%B7%B7%E5%85%83%20%C2%B7%20%E5%8D%83%E9%97%AE%20%C2%B7%20DeepSeek-5B6F80?style=flat-square">
  <img alt="Supabase" src="https://img.shields.io/badge/Data-Supabase-5E8C6A?style=flat-square&logo=supabase&logoColor=white">
  <img alt="Cloud Run" src="https://img.shields.io/badge/Deploy-Cloud%20Run-5E8C6A?style=flat-square&logo=googlecloud&logoColor=white">
  <img alt="Tests" src="https://img.shields.io/badge/tests-500%2B-5E8C6A?style=flat-square">
</p>

<!-- 演示视频上传后，把链接放在这里：<p align="center"><a href="视频链接">🎬 观看 3 分钟演示</a></p> -->

---

**Wander List 是一个会自己排行程、也会自己改行程的旅行 Agent。** 输入目的地、日期、人数和预算，它从高德 / Google 的真实地点里挑景点和餐厅，用确定性算法排出每一分钟都算得通的逐日行程；出发后一句「把故宫挪到第三天」「全部往后推一小时」就能改；回来以后，同行人的账一键算清，最少几笔转账就能平账。

<table>
  <tr>
    <td align="center"><b>100%</b><br><sub>20 城评估生成成功率</sub></td>
    <td align="center"><b>100%</b><br><sub>硬约束通过率<br>（开放时间 · 通勤 · 饭点）</sub></td>
    <td align="center"><b>100%</b><br><sub>地点来自真实地图数据<br>LLM 不编造地点</sub></td>
    <td align="center"><b>1.0 s</b><br><sub>单点修改 P50<br>（线上实测）</sub></td>
    <td align="center"><b>500+</b><br><sub>自动化测试</sub></td>
  </tr>
</table>

## 目录

- [为什么做这个](#为什么做这个)
- [产品截图](#产品截图)
- [功能](#功能)
- [Agent 是怎么工作的](#agent-是怎么工作的)
- [评估](#评估)
- [系统架构](#系统架构)
- [合规与安全](#合规与安全)
- [本地运行](#本地运行)
- [仓库结构](#仓库结构)
- [团队](#团队)
- [路线图与已知限制](#路线图与已知限制)
- [文档](#文档)

## 为什么做这个

用通用 AI 聊天机器人排旅行，常见三个问题：

1. **排出来的行程走不通。** 博物馆周一闭馆、两个景点隔着半座城、午饭排在下午三点。LLM 擅长写文案，不擅长算时间表。
2. **改一处就要全部重来。** 想换掉一个景点，只能重新生成，之前满意的安排也一起没了。
3. **路上的账没人管。** 四个人出去玩，谁付了什么、最后谁该给谁多少钱，回来还要再对一次账。

Wander List 的做法是：**LLM 负责理解和挑选，确定性算法负责求解。** 地点只从地图服务里来，时间表由排期算法保证可行，修改只动受影响的那一段，记账和结算在同一个 App 里闭环。

## 产品截图

<!--
截图放在 docs/assets/screenshots/，文件名和下面一致（竖屏 iPhone 截图，宽度 ≥ 800px）。
-->

<table>
  <tr>
    <td align="center"><img src="docs/assets/screenshots/new-trip.png" width="200"><br><sub>输入目的地、日期、预算</sub></td>
    <td align="center"><img src="docs/assets/screenshots/itinerary.png" width="200"><br><sub>逐日行程卡片</sub></td>
    <td align="center"><img src="docs/assets/screenshots/chat.png" width="200"><br><sub>一句话改行程</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/assets/screenshots/map.png" width="200"><br><sub>每日路线地图</sub></td>
    <td align="center"><img src="docs/assets/screenshots/compare.png" width="200"><br><sub>机票 / 火车 / 酒店与已验证预算</sub></td>
    <td align="center"><img src="docs/assets/screenshots/settlement.png" width="200"><br><sub>AA 结算与消费构成</sub></td>
  </tr>
</table>

## 功能

### 出发前：生成一份真的能走的行程

- **一次生成完整行程**：目的地、日期、人数、预算、节奏（轻松 / 正常 / 紧凑），再加一句「还有什么想说的」（想睡懒觉、带老人、不吃辣）
- **真实地点**：景点和餐厅全部来自高德（国内）或 Google Places（海外），每张卡片有评分、封面图和推荐理由
- **时间表经过求解**：考虑开放时间、闭馆日、路上时间（短距离按步行、长距离按打车估算）、午饭和晚饭时段
- **需提前购票 / 预约提醒**：热门景点在卡片上打标
- **四段预算**：门票、餐饮、市内交通、住宿分开估算；机票 / 火车 / 酒店的价格由你在官方渠道确认后填回来，算作「已验证预算」
- **比价入口**：机票参考价（Travelpayouts）、携程 / Google Flights、铁路 12306、酒店搜索；选定的酒店会成为行程的出发点
- **景点榜和餐厅榜**：附近高分景点和餐厅，一键「加入行程」，后端会排到当天最顺路的位置

### 路上：随时改，只动该动的地方

- **卡片 ⋯ 菜单**：换一个、删掉、改时间、从榜单加入，景点和用餐都支持；只重排当天受影响的时段，其他安排不动
- **AI 对话改行程**：在行程页底部直接说，支持 12 种操作——
  - 调时间：整体往后推、某天晚到 / 早走、某一站改时间
  - 删、换、挪：删掉、换附近的、换成你点名的地方、挪到另一天、两天互换、清空某天（可以只留晚饭）
  - 加：在附近加景点、加一顿午饭 / 晚饭、加上你点名的地方
- **地图**：每天的路线和站点一屏看完；在中国大陆时自动做 GCJ-02 坐标转换，标点不偏移
- **导出到系统日历**：每个行程一个独立日历，需要购票的景点提前 2 天提醒
- **离线缓存**：没网也能看已经生成的行程
- **中英双语**：界面和 AI 对话都支持中文和英文

### 回来后：账一次算清

- **邀请码加入**：同行人用邀请码加入同一个 trip，数据实时同步
- **每日记账 + 全员确认**：每晚提醒记当天的消费，所有人确认后锁定
- **最少转账结算**：n 个人最多 n−1 笔转账；有结算单和消费构成图
- **不经手资金**：只告诉你谁该转给谁、转多少，在收款信息里留支付宝昵称，转账由用户自己完成

## Agent 是怎么工作的

### 设计原则

| | LLM 负责 | 确定性代码负责 |
|---|---|---|
| 生成 | 理解自由文本需求、从候选里挑景点、写一句话推荐理由、判断是否需要提前购票 | 地图核实、地理聚类分天、排期求解、找餐厅、硬约束复查、预算估算 |
| 修改 | 把一句话理解成结构化操作 | 执行操作、重排受影响的那一天、给饭点补真实餐厅 |

**LLM 不生成地点，也不决定时间。** 它挑出的每个地点都要在地图服务里核实到；时间表由算法算出来，所以一定满足开放时间、路上时间和饭点约束。

### 生成流程（LangGraph）

```mermaid
flowchart LR
    A[budget_gate<br>预算闸门] --> B[parse_intent<br>理解需求]:::llm
    B --> C[fetch_candidates<br>LLM 挑选 + 地图核实]:::llm
    C --> D[cluster_by_geo<br>按方向分天]
    D --> E[schedule_days<br>VRPTW 排期]
    E --> F{validate<br>硬约束复查}
    F -- 不通过，最多重排 2 次 --> D
    F --> G[insert_restaurants<br>真实餐厅]
    F --> H[booking_flags<br>购票 / 预约]:::llm
    F --> I[format_output<br>推荐理由]:::llm
    G & H & I --> J[estimate_budget<br>四段预算]
    classDef llm fill:#FDE8C8,stroke:#D9A441,color:#2A2F36
```

<sub>橙色节点调用 LLM，其余是确定性代码。</sub>

### 排期求解

每一天是一个简化版的 **VRPTW（带时间窗的车辆路径问题）**：

- **顺序**：每天 ≤ 6 个景点时枚举全部顺序（6! = 720），选不漏饭、通勤最短、结束最早的方案
- **时间窗**：按景点当天的开放时间排；等开门最多 90 分钟，超过就换顺序
- **路上时间**：直线距离 × 1.3 绕行系数，按步行（4.5 km/h）和打车 / 地铁（25 km/h + 15 分钟上下车）中较快的估算；去吃饭留 15 分钟
- **饭点**：午饭 11:00–14:00；晚饭是硬约束——当天时间覆盖 17:30–20:30 就一定有晚饭，排不下宁可少一站
- **硬约束**：闭馆、超出当天时间范围、单日通勤 > 150 分钟 → 不可行，去掉优先级最低的景点重排

### AI 对话：计划 → 执行 → 检查

```mermaid
sequenceDiagram
    participant U as 用户
    participant L as LLM
    participant S as 排期引擎
    U->>L: 「把故宫挪到第三天，晚饭去四季民福」
    L->>S: move(D1-2 → 第 3 天) · add_named(第 2 天, 四季民福, dinner)
    S-->>L: 第 2 个失败：这个时段不营业
    L->>S: 换个做法再试一次（最多 1 轮）
    S-->>U: 按执行后的真实行程回复：挪到了哪天、去掉了什么、哪里没改成
```

- LLM 只看得到 `D2-3` 这样的编号，碰不到数据库 id
- 回复按执行后的真实结果写：做了什么、去掉了什么、哪里没改成都照实说，不会提前说「已经安排好了」
- 改完以后，受影响那几天没有具体地点的饭点会自动补上附近的真实餐厅

### 多模型路由与降级

| 顺序 | 模型 | 说明 |
|---|---|---|
| 主力 | 腾讯混元 `hy3`（TokenHub） | 关闭深度思考，单句理由约 2.7 秒 |
| 备用 | 通义千问 `qwen-plus` | 主力超时或出错时自动切换 |
| 第三备用 | DeepSeek `deepseek-chat` | — |
| 全部不可用 | 规则解析 + 模板文案 | **行程照样能生成**，只是没有 LLM 写的推荐理由 |

三家都是 OpenAI 兼容接口，切换只改 `base_url`。

## 评估

`agent/evals/` 有两套评估：

- **fixture 回归**（不调用付费 API）：每次改排期算法都跑，前后对比
- **20 城真实评估**：国内 10 城（北京、成都、西安、杭州……）+ 海外 10 城（东京、巴黎、纽约、曼谷……），覆盖 3 种节奏 × 2–7 天 × 宽松 / 紧张预算

**主结果**（混元 hy3，20 个用例，2026-10-25）：

| 指标 | 目标 | 结果 |
|---|---|---|
| 生成成功率 | ≥ 95% | **100%** ✅ |
| 硬约束通过率 | 100% | **100%** ✅ |
| 兴趣覆盖率 | ≥ 80% | **100%** ✅ |
| 真实地点占比 | — | **100%** |
| 预算偏差在 ±10% 内 | — | **100%** |
| 真实餐厅填充率 | — | 93% |
| 单点修改 P50（线上） | < 3 s | **1.0 s** ✅ |
| 生成 P50 / P95 | < 12 s / < 25 s | 15.1 s / 25.4 s ❌ |

<sub>生成延迟是从纽约调用国内模型 API 测得的端到端时间。漏餐问题在 11-20 的版本里改成晚饭硬约束，fixture 回归中为 0。</sub>

<p align="center">
  <img src="agent/evals/results/report-main.png" alt="主评估结果" width="85%">
</p>

**三个模型跑同一套国内用例**：质量基本一致（成功率、硬约束、兴趣覆盖都是 100%），DeepSeek 最快（P50 15.0 s），千问和 DeepSeek 的餐厅填充率略高（90% vs 86%）。完整报告见 [`report-models.md`](agent/evals/results/report-models.md)。

<p align="center">
  <img src="agent/evals/results/report-models.png" alt="三模型对比" width="85%">
</p>

## 系统架构

```mermaid
flowchart LR
    APP["📱 iOS App<br>Expo / React Native<br>行程 · 地图 · AI 对话 · 比价 · 记账"]
    subgraph GCP["Google Cloud Run · asia-east1"]
        AG["wander-agent<br>FastAPI + LangGraph<br>生成 · 修改 · 对话 · 榜单"]
        BE["wanderlist-backend<br>FastAPI<br>trips · 比价 · 记账 · 图片代理"]
    end
    SB[("Supabase · Singapore<br>Postgres + RLS · Auth<br>Realtime · 结算 Edge Function")]
    LLM["混元 · 千问 · DeepSeek"]
    MAP["高德 · Google Places"]
    PRICE["Travelpayouts<br>机票参考价"]
    APP --> AG
    APP --> BE
    APP <-- 读写 · 实时同步 · 结算 --> SB
    AG --> SB
    BE --> SB
    AG --> LLM
    AG --> MAP
    BE --> MAP
    BE --> PRICE
```

| 层 | 技术选型 |
|---|---|
| 客户端 | React Native 0.88 + Expo SDK 58、expo-router、react-native-maps、expo-calendar；EAS 云构建 |
| Agent | Python · FastAPI · LangGraph；OpenAI 兼容的多模型路由 |
| 后端 | Python · FastAPI；Provider Adapter（高德 / Google / 机票 / 酒店） |
| 数据 | Supabase：Postgres + 行级安全（RLS）+ Auth + Realtime + Edge Functions（Deno） |
| 部署 | Google Cloud Run；密钥放在 Secret Manager |
| CI | GitHub Actions：backend / agent 的 ruff + pytest、App 的 typecheck + 打包冒烟测试；合并后自动部署 backend |

**双市场 Provider Adapter**：同一套代码按目的地国家切换数据源——国内走高德，海外走 Google Places，对 Agent 暴露同一个 `POI` 模型。

## 合规与安全

- **没有爬虫**：地点来自高德 / Google 官方 API；机票参考价来自 Travelpayouts 官方数据接口；火车票没有公开查价接口，引导用户去铁路 12306 官方渠道查询后手动填写
- **不显示假价格**：拿不到可验证报价时只给官方搜索入口，绝不用固定演示价格
- **不接支付、不经手资金**：结算只给出转账清单，转账由用户自己完成；不存储任何支付凭证
- **数据隔离**：所有用户数据表都开启 RLS，按 trip 成员身份控制读写
- **密钥不进客户端**：第三方 API key 只在服务端（Secret Manager），地图图片通过后端代理返回

## 本地运行

需要：Node 22、Python 3.12+、一个 Supabase 项目（或者向 B 要开发环境的 URL 和 anon key）。

```bash
git clone https://github.com/DAzyyyyy/Wander_List.git
cd Wander_List
```

**App**

```bash
cd ios
npm ci
cp .env.example .env
npx expo start --go
```

`.env` 里填 `EXPO_PUBLIC_SUPABASE_URL` 和 `EXPO_PUBLIC_SUPABASE_ANON_KEY`，默认连线上的 backend 和 agent。按 `i` 打开 iOS 模拟器。项目装了 `expo-dev-client`，用 Expo Go 时必须加 `--go`；导出日历需要 development build。

**Agent**

```bash
cd agent
python3 -m venv .venv
source .venv/bin/activate
pip install -e .
cp .env.example .env
uvicorn app.main:app --reload --port 8001
```

**Backend**

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -e .
cp .env.example .env
uvicorn app.main:app --reload --port 8000
```

**测试**

```bash
cd agent && pytest -q
cd backend && pytest -q
cd ios && ./node_modules/.bin/tsc --noEmit -p . && ./node_modules/.bin/vitest run
cd agent && python -m evals.run
```

最后一条是 fixture 回归评估，不调用付费 API。数据库 migration 只由 B 负责（`supabase/migrations/`），其他人不需要装 Supabase CLI。

## 仓库结构

```
Wander_List/
├── ios/              App（Expo / React Native）：src/app 页面路由，src/features 按功能分模块
├── agent/            AI Agent：app/graph 排期与工作流，app/api 接口，app/prompts 版本化 prompt，evals 评估
├── backend/          业务后端：trips / 比价 / 记账 / 图片代理，providers/ 双市场数据源
├── supabase/         migrations（表结构、RLS、Realtime）+ functions/settle-expenses（结算）
├── docs/             design/ 设计文档，implementation_plans/ 分阶段任务拆解
├── openapi.yaml      App ↔ 服务端接口契约
└── .github/workflows CI
```

## 团队

四个学生，按模块分工：

| 角色 | 成员 | 负责 |
|---|---|---|
| A · App 主程 | [@JulianaQin](https://github.com/JulianaQin) | App 框架与核心层、设计系统、行程卡片、地图、榜单、日历导出、离线缓存 |
| B · 后端与数据 | [@TracyWang0904](https://github.com/TracyWang0904) | Supabase 表结构与 RLS、FastAPI 后端、双市场 Provider（高德 / Google / 机票 / 酒店） |
| C · AI Agent | [@jocelynyang-403](https://github.com/jocelynyang-403) | LangGraph 生成流程、排期求解、单点修改与 AI 对话、多模型路由、评估体系 |
| D · 记账与比价（队长） | [@DAzyyyyy](https://github.com/DAzyyyyy) | 记账与最少转账结算、比价与已验证预算、收藏、中英双语、体验打磨 |

## 路线图与已知限制

- **生成延迟**：P50 15 秒，还没达到 12 秒的目标。下一步：并行化候选核实、缓存热门城市的候选池
- **酒店价格**：Hotellook 酒店 API 已关闭，目前只提供搜索入口，总价由用户确认后填写
- **火车票**：12306 没有公开查价接口，只能手动填写
- **路上时间**：用直线距离估算，还没接路径规划 API；离当天最后一站很远的酒店，回程时间没有计入
- **海外日历时区**：海外行程导出日历时按手机时区显示

## 文档

| 文档 | 内容 |
|---|---|
| [docs/design/README.md](docs/design/README.md) | 产品边界与核心架构决策 |
| [agent-design.md](docs/design/agent/agent-design.md) | LangGraph 工作流与约束求解 |
| [architecture.md](docs/design/backend/architecture.md) · [api.md](docs/design/backend/api.md) · [providers.md](docs/design/backend/providers.md) | 服务拓扑、接口契约、Provider Adapter |
| [schema.md](docs/design/database/schema.md) · [security-rules.md](docs/design/database/security-rules.md) | 表结构（金额一律整数分）与 RLS 策略 |
| [ios-architecture.md](docs/design/client/ios-architecture.md) · [screens.md](docs/design/client/screens.md) · [design-tokens.md](docs/design/client/design-tokens.md) | App 分层、页面清单、设计规范 |
| [implementation_plans/](docs/implementation_plans/README.md) | Phase 0–6 任务拆解、分工与协作规范 |

**协作规范**：任何人不直接 push `main`；改 `openapi.yaml` 或 `supabase/migrations/` 必须发 PR 并 @ 全组；migration 只由 B 编写和执行。详见 [implementation_plans/README.md](docs/implementation_plans/README.md)。

---

<p align="center"><sub>为支付宝 × 腾讯 AI 创意大赛而做</sub></p>
