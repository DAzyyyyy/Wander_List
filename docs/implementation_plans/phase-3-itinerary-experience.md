# Phase 3 — 行程体验

**目标：** 从"能生成"到"好用"。一键修改、地图、日历、榜单。**这是 demo 视频里镜头最多的部分。**

**前置：** Phase 2 出口检查通过。

---

## C — replan 接口

### Task 3.1 — `POST /api/itinerary/replan` `feature/p3-replan`
契约见 `docs/design/backend/api.md`。要点：
- 只重排目标 item 所在的那一天
- `locked = true` 的 item 绝不动
- 返回 `affected_item_ids`，前端局部刷新
- **P50 < 3 秒**。达不到就缩小候选集，不要加 LLM 调用

三种 action：
| action | 行为 |
|---|---|
| `replace` | 换一个同类景点，同日其他点时间顺延 |
| `remove` | 删掉，后续时间前移，空出的时段标 `free` |
| `shift_time` | 只调时间，校验开放时间 |

### Task 3.2 — 需预订 / 需购票标注 `feature/p3-booking-flags`
数据优先来自 Provider（高德 `biz_ext`、Google `businessStatus` 等）；缺失时用 LLM 兜底判断（"故宫需要提前预约吗"），结果写进 `poi_cache` 避免重复问。

### Task 3.3 — 榜单接口 `feature/p3-rankings`
`GET /api/rankings?city=&type=`，按 `rating × log(review_count)` 排序，24 小时缓存。

---

## A — 卡片交互与周边页面

### Task 3.4 — 卡片交互完整版 `feature/p3-cards-interactive`
- 左右滑动（`ScrollView` + `scrollTargetBehavior(.viewAligned)`，比 `TabView` 更可控）
- Day tab 横向切换，切换时卡片有过渡动画
- 卡片内容：封面、名称、时段、时长、评分、到下一站通勤方式+时长
- 🎫 需购票 / 📅 需预定 角标醒目

### Task 3.5 — 一键修改 `feature/p3-one-tap-replan`
- 卡片 `⋯` → ActionSheet（换一个 / 删掉 / 调整时间）
- **乐观更新**：立刻把卡片置灰转圈，调 replan，成功后卡片翻转成新内容
- 只刷新 `affected_item_ids` 里的卡片，**绝不整页 reload**
- 失败回滚并 toast

> 这个交互是产品的核心记忆点。**A 至少花两天把动画打磨到顺滑**，评委看的就是这一下。

### Task 3.6 — 单日地图 `feature/p3-map`
MapKit 画当日 route（住宿为起点），marker 点击联动卡片，支持全屏。

### Task 3.7 — 导出日历 `feature/p3-calendar-export`
- EventKit，`requestWriteOnlyAccessToEvents()`（iOS 17 新 API）
- 为每个 trip 建独立 `EKCalendar`，用户可一键删除
- 事件含地点（能直接点开导航）、备注里放 `notes` 和购票提醒
- **`Info.plist` 必须加 `NSCalendarsWriteOnlyAccessUsageDescription`，漏了直接崩溃**

### Task 3.8 — 榜单页 `feature/p3-rankings-ui`
景点 / 餐厅两 tab，点击「加入行程」→ 选择插入到哪一天 → 调 replan 的 insert 变体。

### Task 3.9 — 离线缓存 `feature/p3-offline-cache`
SwiftData 存已生成行程，无网时可看。**现场演示网络不稳时这是救命的。**

---

## Phase 3 出口检查
- [ ] 点「换一个」后 3 秒内卡片翻转成新景点，同日其余卡片时间自动顺延
- [ ] 导出日历后在系统日历 App 里能看到全部行程，地点可点开导航
- [ ] 地图 route 正确（**特别检查国内坐标没偏**）
- [ ] 飞行模式下打开 App 仍能看到已生成行程
