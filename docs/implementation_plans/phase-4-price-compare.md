# Phase 4 — 比价与支付跳转

**目标：** 交通和酒店比价，选中后跳第三方 App 完成支付。**我们不碰钱。**

**前置：** Phase 2 的 Provider 层完成。可与 Phase 3 并行。

---

## B — 数据源

### Task 4.1 — FlightProvider `feature/p4-flight-provider`
- 海外：Amadeus Test 环境（OAuth2 token 30 分钟自动刷新）
- 国内：**默认假设联盟 API 拿不到**，实现 deep link 降级——价格返回 `null`，`deep_link` 拼携程搜索页 scheme，`web_fallback` 拼 H5 链接
- 需要 城市名 → IATA 三字码 映射表，自己维护常用 50 城的 JSON

### Task 4.2 — HotelProvider `feature/p4-hotel-provider`
同上。海外 Booking Affiliate / Amadeus Hotel，国内 deep link。
额外返回 `lat/lng/rating/distance_to_center_m`，因为**选定酒店后要回写 `trips.base_*`，它是行程 route 的起点**。

### Task 4.3 — 比价接口 `feature/p4-search-api`
`GET /api/search/flights`、`GET /api/search/hotels`，30 分钟缓存写 `price_quotes`，按价格排序并标「最便宜」「性价比最高」。

---

## D — 比价 UI 与跳转

### Task 4.4 — 比价结果页 `feature/p4-compare-ui`
- 机票 / 火车 / 酒店三 tab，复用 A 的 `WLCard`
- 每行：价格、供应商、关键信息、「去 XX 预订」
- 价格为 `null` 时显示「去携程查价」而不是「¥0」
- 顶部合规提示：**价格由第三方提供，以对方页面为准**

### Task 4.5 — Deep link 跳转与降级 `feature/p4-deeplink`
```swift
if UIApplication.shared.canOpenURL(scheme) { open(scheme) }
else { openSafari(webFallback) }
```
`Info.plist` 的 `LSApplicationQueriesSchemes` 要加 `ctrip`、`taobaotravel`、`alipay` 等，**不加 `canOpenURL` 永远返回 false**。

### Task 4.6 — 选定酒店回写 `feature/p4-base-hotel`
用户选定住宿 → `PATCH /api/trips/:id/base` → 提示「要按新住宿重新规划路线吗？」→ 调 generate 出新版本。

---

## Phase 4 出口检查
- [ ] 东京行程能列出真实机票选项并跳转
- [ ] 成都行程能跳携程搜索页（未装 App 时降级到 Safari）
- [ ] 选定酒店后重新生成，行程 route 起点变了
- [ ] 合规提示在每个比价页都有
