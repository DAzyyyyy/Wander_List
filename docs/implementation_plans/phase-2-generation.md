# Phase 2 — 生成主链路

**目标：** 用户在 App 里填一个真实目的地，Agent 用真实 POI 数据生成行程，卡片能看。**这是整个项目的生死线。**

**前置：** Phase 1 出口检查通过。

---

## B — Provider Adapter（Phase 2 最重的活）

### Task 2.1 — 归一化模型与接口定义 `feature/p2-provider-protocol`
按 `docs/design/backend/providers.md` 定义 `POI` / `Quote` / 三个 Protocol。
**先定 model 再写实现**，C 直接依赖这个 model 写 Agent。

### Task 2.2 — 高德 POIProvider `feature/p2-amap-provider`
- `search` / `nearby` / `route`
- 评分字段 `biz_ext.rating` 是字符串且常为空 → 默认值策略
- **GCJ-02 → WGS-84 坐标转换**，入库前做。忘了这步地图上会偏 300–500 米
- 开放时间解析成统一 jsonb 格式

### Task 2.3 — Google Places Provider `feature/p2-google-provider`
- `places:searchText` / `searchNearby`
- **`X-Goog-FieldMask` 必须显式声明**，否则按最贵档计费，免费额度几天就烧光
- `regularOpeningHours.periods` 转统一格式

### Task 2.4 — 缓存层 `feature/p2-poi-cache`
- 读：`poi_cache` 命中且未过期 → 直接返回；否则调 Provider 并回写
- 写：POI TTL 7 天
- Redis 热层可选，比赛规模下 Postgres 够用，**时间紧就跳过 Redis**

### Task 2.5 — 契约测试 `feature/p2-provider-contract-test`
```python
@pytest.mark.parametrize("city,country", [("成都","CN"), ("Paris","FR")])
async def test_poi_shape(city, country):
    provider = poi_provider_for(country)
    pois = await provider.search(city, "restaurant", None, 10)
    assert len(pois) > 0
    for p in pois: POI.model_validate(p)   # 同一个 model 两边都过
```
**这条测试就是"双市场架构"的唯一证明，答辩要截图。**

---

## C — Agent 真实生成

### Task 2.6 — LangGraph 图搭建 `feature/p2-langgraph`
七个节点接起来，`PlanState` 定义，每个节点耗时写进 `agent_runs.node_timings`。

### Task 2.7 — `parse_intent` + `fetch_candidates` `feature/p2-intent-candidates`
- LLM 把自由文本 + profile 转成结构化偏好，**JSON mode，输出必须能被 Pydantic 校验**，失败重试 1 次后降级到规则解析
- 按 interests 拉 `3 × 天数 × 每日景点数` 的候选，去重

### Task 2.8 — `cluster_by_geo` + `schedule_days` `feature/p2-scheduler`
核心求解器，按 `docs/design/agent/agent-design.md` 的算法实现。
- 地理聚类分天
- 最近邻 + 2-opt 排序（n ≤ 5 直接全排列）
- 开放时间校验、通勤时长、`daily_start/end` 窗口
- 超时砍最低优先级景点

### Task 2.9 — `insert_restaurants` + `validate_constraints` `feature/p2-meals-validate`
- 午餐 11:30–13:00、晚餐 17:30–19:30 锚点，`nearby(1km, rating≥4.3)`
- 硬约束检查失败 → 回 `schedule_days`，最多重试 2 次；仍失败返回 `BUDGET_INFEASIBLE` 或放宽软约束

### Task 2.10 — `estimate_budget` + `format_output` `feature/p2-estimate-format`
- 四段预算估算 + 人均
- LLM 给每个 item 写一句话理由（`notes`），**限 30 字以内**，长了卡片放不下
- 写入 `itineraries` + `itinerary_items`

### Task 2.11 — 异步与降级 `feature/p2-async-degrade`
- 25s 未完成 → 返回 `run_id`，iOS 转异步等 Realtime
- LLM 三家全挂 → 跳过 LLM 节点仍能出行程（**demo 里要演这个**）

---

## A — 输入与生成中体验

### Task 2.12 — Trip 输入表单 `feature/p2-trip-input`
目的地搜索联想（走 `POIProvider`）、日期区间、人数、预算滑杆、住宿偏好、一句话补充。

### Task 2.13 — 生成中页面 `feature/p2-generating`
- 订阅 Realtime / 轮询 `run_id`
- **展示当前节点的人话版本**："正在挑选景点…" → "正在规划路线…" → "正在挑餐厅…"
- 失败态：`BUDGET_INFEASIBLE` 提示最低可行预算并引导改预算

### Task 2.14 — 预算预览卡 `feature/p2-budget-preview`
四段 breakdown + 人均，「查看详细行程」进卡片页。

### Task 2.15 — 行程卡片 v1 `feature/p2-itinerary-cards-v1`
先把静态卡片渲染出来（左右滑动、Day tab、角标）。交互留到 Phase 3。

---

## Phase 2 出口检查（这是第一个"能演"的里程碑）
- [ ] 输入「成都 / 10月1日–10月4日 / 3人 / 6000元」→ 30 秒内出 3 天行程，景点真实、时间不冲突
- [ ] 同样流程对「东京」跑通（走 Google Places）
- [ ] Provider 契约测试两地都过
- [ ] 断掉 LLM（改错 key）仍能生成
- [ ] 录一段 30 秒屏幕录像发群里 — **这是你们第一个能给评委看的东西**
