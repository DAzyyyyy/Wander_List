# Wander List — Agent 设计（LangGraph）

**这是答辩亮点 2。** 核心主张：我们不是"让 LLM 写一段行程文案"，而是 **LLM 负责语义理解和兜底判断，确定性代码负责约束求解**。这句话 C 要在答辩上讲出来。

## 工作流

```
parse_intent
    ↓
fetch_candidates ──(调 B 的 POIProvider)
    ↓
cluster_by_geo          ← KMeans / 贪心地理聚类，把景点按天分组
    ↓
schedule_days           ← 开放时间 + 通勤时长 + pace 的排期求解
    ↓
insert_restaurants      ← 景点 1km 内 rating ≥ 4.3
    ↓
validate_constraints ──(失败则回到 schedule_days，最多 2 次)
    ↓
estimate_budget
    ↓
format_output
```

State：
```python
class PlanState(TypedDict):
    trip: Trip
    profile: Profile
    candidates: list[POI]
    clusters: list[list[POI]]      # index = day_index - 1
    days: list[DaySchedule]
    violations: list[Violation]
    retry_count: int
    est: BudgetEstimate
```

### 实际实现（Task 2.6，`agent/app/graph/workflow.py`）

在上面 8 个节点的基础上，实际的图多了两个节点：**`budget_gate`**（预算闸门：预算比最低还低就不排，省掉所有 LLM 调用），以及 **`booking_flags`**（判断需购票 / 需预约，Task 3.2）。另外，排期定下来之后，`insert_restaurants`、`booking_flags`、`format_output` 三个节点**并发执行**，三个都完成后才进入 `estimate_budget`。橙色节点调用 LLM，蓝色节点是确定性代码。每个 LLM 节点都有规则或模板兜底。

```mermaid
flowchart TD
    start([开始]) --> budget_gate[budget_gate<br/>预算闸门]
    budget_gate --> parse_intent[parse_intent<br/>理解需求 · LLM]
    parse_intent --> fetch[fetch_candidates<br/>LLM 推荐 + 地图核实]
    fetch --> cluster[cluster_by_geo<br/>Sweep 地理聚类]
    cluster --> schedule[schedule_days<br/>VRPTW 排期求解]
    schedule --> validate{validate_constraints<br/>硬约束复查}
    validate -. 不通过：去掉违规景点重排，最多 2 次 .-> cluster
    validate --> rest[insert_restaurants<br/>真实餐厅 · 地图]
    validate --> flags[booking_flags<br/>购票/预约 · LLM]
    validate --> fmt[format_output<br/>推荐理由 · LLM]
    rest --> budget[estimate_budget<br/>四段预算]
    flags --> budget
    fmt --> budget
    budget --> done([写库])
    classDef llm fill:#fde7c8,stroke:#d9822b,color:#222
    classDef det fill:#dceefb,stroke:#2b6cb0,color:#222
    class parse_intent,fetch,flags,fmt llm
    class budget_gate,cluster,schedule,validate,rest,budget det
```

![LangGraph](langgraph.png)

- 运行 `python -m app.graph.workflow` 可以打印 LangGraph 自动导出的图
- eval 和 CLI 用的是同一张图，直接从 `cluster_by_geo` 开始（候选由 fixture 提供）
- 每个节点的耗时记录在 `agent_runs.node_timings.timing_ms.nodes`；生成过程中，`GET /api/agent/runs/{id}` 返回 `current_node`，供生成中页面显示进度

## 各节点职责

| 节点 | LLM? | 逻辑 |
|---|---|---|
| `parse_intent` | ✅ | 自由文本 → 结构化偏好（"想拍照""带老人"→ 低强度 + 景观类） |
| `fetch_candidates` | ❌ | 按 interests 拉 3× 天数 × 景点数 的候选，去重 |
| `cluster_by_geo` | ❌ | 以 `base_lat/lng` 为中心，按天做地理聚类，最小化当日总通勤 |
| `schedule_days` | ❌ | 核心求解器，见下 |
| `insert_restaurants` | ❌ | 午/晚餐时段插入，`nearby(1km, rating>=4.3)`，避开 diet 冲突 |
| `validate_constraints` | ❌ | 硬约束检查 |
| `estimate_budget` | ❌ | 交通 + 住宿 + 门票 + 餐饮均价 |
| `format_output` | ✅ | 给每个 item 写一句话推荐理由（`notes` 字段），这是用户唯一感知到"AI 在说话"的地方 |

## 排期求解（`schedule_days`）

输入：当日景点集合、`profile.pace`、`daily_start/end`、开放时间、住宿坐标。

```
1. 每天景点数 = {chill:2, balanced:3, packed:4}[pace]
2. 从 base 出发，按最近邻 + 2-opt 优化顺序（n≤5，暴力全排列也行，5!=120）
3. 依次分配时间：
   arrive = prev_end + travel_min(prev, cur)
   start  = max(arrive, opening_today.start)
   end    = start + (avg_duration_min or category_default)
   若 end > opening_today.end  → 标记 violation，尝试与同日其他景点换序
4. 午餐锚定 11:30–13:00，晚餐 17:30–19:30，插在最近的景点间隙
5. 全天结束时间 > daily_end → 砍掉优先级最低的景点（rating × interest_match 最低）
```

**硬约束（违反必须 replan）：**
- 景点在当日闭馆
- 单日总时长超出 `daily_start ~ daily_end`
- 单日通勤总时长 > 150 分钟
- 预算估算 > `trips.budget_cents` × 1.1

**软约束（尽量满足，违反只记录）：**
- 兴趣覆盖：每个 `interests` 标签至少出现一次
- 同类景点不连排（两个博物馆不挨着）

## replan（一键修改）

**契约：只动目标 item + 同日受影响的时间，别的天完全不动。**
```
1. 取出 item 所在的 day
2. 把 item 移出候选，locked=true 的全部保留
3. 从 candidates 里选替补：同 category、未使用过、距离同日其他点最近、rating 最高
4. 只对这一天重跑 schedule_days
5. 返回新 item + 受影响的 item id 列表
```
目标延迟 **< 3 秒**（因为是用户点按钮的即时反馈）。达不到就减少候选集大小，不要加 LLM 调用。

## 模型路由

```python
MODELS = {
  "primary":  ("hunyuan",  "hunyuan-turbo",        "https://api.hunyuan.cloud.tencent.com/v1"),
  "fallback": ("qwen",     "qwen-plus",            "https://dashscope.aliyuncs.com/compatible-mode/v1"),
  "backup":   ("deepseek", "deepseek-chat",        "https://api.deepseek.com/v1"),
}
```
三家都是 OpenAI-compatible，用同一个 client，只换 `base_url` / `api_key` / `model`。
失败链：primary 超时 8s → fallback → backup → 三个都挂则跳过 LLM 节点（`parse_intent` 用规则解析，`format_output` 用模板文案），**行程照样能生成**。这个降级路径要在 demo 里演一遍，评委会印象深刻。

Prompt 版本管理：`agent/prompts/{node}/v{n}.txt`，`agent_runs.prompt_version` 记录用的哪版。

## 评估集

`agent/evals/cases.yaml`：**10 个国内 + 10 个海外**目的地。
```yaml
- id: cd-3d-balanced
  city: 成都
  country: CN
  days: 3
  pace: balanced
  budget_cents: 400000
  interests: [food, history]
  expect:
    items_per_day: 3
    no_closed_venue: true
    max_commute_min: 150
    within_budget: true
```

跑分脚本 `python -m evals.run` 输出：

| 指标 | 目标 |
|---|---|
| 生成成功率 | ≥ 95% |
| 硬约束通过率 | 100% |
| P50 端到端延迟 | < 12s |
| P95 端到端延迟 | < 25s |
| replan P50 | < 3s |
| 兴趣覆盖率 | ≥ 80% |

**这张表直接贴进答辩 PPT。** 有数字的 demo 和没数字的 demo 差距极大。
