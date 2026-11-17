# Wander List — REST API 契约

Base URL：`https://api.wanderlist.app`（Cloud Run 自定义域）
所有请求带 `Authorization: Bearer <supabase_jwt>`。
**第一周必须冻结这份文档 + `openapi.yaml`。之后改接口必须发 PR 并 @ 全组。**

> 读操作（列 trip、读行程、读账单）iOS 端**直接走 Supabase SDK**，不走这里。
> 这里只列写操作和需要外部数据的接口。

---

## Profile

### PATCH `/api/profile`
```json
{ "pace": "balanced", "daily_start": "09:00", "daily_end": "21:00",
  "interests": ["food","history"], "diet": [], "lodging_pref": "hotel",
  "daily_reminder_time": "21:00", "payment_note": "支付宝：13800001234" }
→ 200 { "profile": { ... } }
```
> `daily_reminder_time` 驱动 iOS 端的每日记账提醒，改完 iOS 要重排本地通知。
> `payment_note` 是用户自填的收款方式备注（支付宝昵称 / 手机号），**只用于生成转账 scheme 和展示**，为空时结算接口的 `alipay_scheme` 返回 `null`。

## Trips

### POST `/api/trips`
```json
{ "title": "成都 4 天", "market": "domestic",
  "destination_city": "成都", "destination_country": "CN",
  "start_date": "2026-10-01", "end_date": "2026-10-04",
  "party_size": 3, "budget_cents": 600000, "currency": "CNY",
  "lodging_pref": "hotel" }
→ 201 { "trip": { "id": "...", "invite_code": "K7QX2M", "status": "draft" } }
```

### POST `/api/trips/members/join`
```json
{ "invite_code": "K7QX2M" } → 200 { "trip_id": "..." }
错误码：INVALID_CODE / ALREADY_MEMBER / TRIP_FULL
```

### GET `/api/trips/:tripId/members`
返回同行成员的角色、昵称、头像和收款备注状态。仅 trip 成员可读。

### DELETE `/api/trips/:tripId/members/me`
当前用户退出行程。创建者不能直接退出；存在支出但尚无全程结算时禁止退出。
错误码：NOT_TRIP_MEMBER / OWNER_CANNOT_LEAVE / UNSETTLED_EXPENSES

### DELETE `/api/trips/:tripId`
删除整个行程（仅创建者）。行程、行程项、成员、账单、结算等子表级联删除，不可恢复。
错误码：NOT_FOUND / NOT_TRIP_OWNER

### PATCH `/api/trips/:tripId/base`
选定住宿后回写，route 起点会变。
```json
{ "base_hotel_name": "成都太古里亚朵", "base_lat": 30.65, "base_lng": 104.08 }
```

## Itinerary（C 负责）

### POST `/api/itinerary/generate`
```json
{ "trip_id": "...", "regenerate": false }
→ 202 { "run_id": "...", "status": "running" }      // 异步，iOS 轮询或订阅 Realtime
```
生成完成后写入 `itineraries` + `itinerary_items`，iOS 通过 Realtime 收到。
> 同步返回也可以（P50 约 8–15s），但**必须支持超时后降级**：25s 未完成返回 `run_id`，让前端转异步。

### POST `/api/itinerary/replan`
**这是 A 那个"一键修改"按钮背后的接口。只改一个 item，其余不动。**
```json
{ "itinerary_id": "...", "item_id": "...",
  "action": "replace",            // replace | remove | shift_time
  "reason": "太远了 / 不想去 / 换个类型",
  "constraints": { "keep_day": true, "category": "attraction" } }
→ 200 { "item": { ...新的 item... }, "affected_item_ids": ["...", "..."] }
```
契约保证：`affected_item_ids` 里不含 `locked = true` 的 item；同日其他 item 的 `start_time` 可能被顺延，前端按返回值局部刷新，不要整页重拉。

### GET `/api/itinerary/:itineraryId/estimate`
```json
→ 200 { "total_cents": 542000, "currency": "CNY",
        "breakdown": { "transport": 180000, "lodging": 220000,
                       "tickets": 52000, "food": 90000 },
        "per_person_cents": 180666 }
```

## Search / 比价（B 负责）

### GET `/api/search/flights?from=PVG&to=CTU&date=2026-10-01&pax=3`
```json
→ 200 { "options": [
  { "provider":"amadeus", "carrier":"CA", "depart":"08:20", "arrive":"11:05",
    "stops":0, "price_cents":89000, "currency":"CNY",
    "deep_link":"ctrip://flight/...", "web_fallback":"https://..." } ] }
```
### GET `/api/search/hotels?city=成都&checkin=&checkout=&pax=3&pref=hotel`
结构同上，额外带 `lat/lng/rating/distance_to_center_m`。
### GET `/api/rankings?city=成都&type=attraction|restaurant&limit=20`
榜单，给"景点排行榜 / 餐厅排行榜"页用。

## Expenses / 分账（D 负责）

> 所有支出都是**用户手动录入**的，没有任何账单导入接口。

### POST `/api/expenses`
单笔。
```json
{ "trip_id":"...", "expense_date":"2026-10-02", "category":"food",
  "title":"火锅", "amount_cents":36000, "currency":"CNY",
  "payer_id":"u1",
  "shares":[{"user_id":"u1"},{"user_id":"u2"},{"user_id":"u3"}] }   // 不传 share_cents = 均摊
→ 201 { "expense": { ... , "shares":[{"user_id":"u1","share_cents":12000}, ...] } }
```

### POST `/api/expenses/batch`
**「今日快速记账」页连续录完多笔后一次提交。** 同一天的多笔一起发，少来回、弱网下更稳。
```json
{ "trip_id":"...", "expense_date":"2026-10-02",
  "expenses":[
    { "category":"food", "title":"火锅", "amount_cents":36000, "currency":"CNY",
      "payer_id":"u1", "shares":[{"user_id":"u1"},{"user_id":"u2"},{"user_id":"u3"}] },
    { "category":"transport", "title":"打车", "amount_cents":4500, "currency":"CNY",
      "payer_id":"u2", "shares":[{"user_id":"u1"},{"user_id":"u2"}] } ] }
→ 201 { "expenses": [ { ... , "shares":[...] }, { ... } ] }
```
契约保证：**整批一个事务**，任何一笔校验失败整批不落库并返回失败项的下标。
```json
→ 422 { "error": { "code":"INVALID_EXPENSE", "message":"...", "retriable": false,
                   "failed_index": 1 } }
```

### POST `/api/expenses/daily-confirm`
```json
{ "trip_id":"...", "bill_date":"2026-10-02" }
→ 200 { "confirmed": 2, "total_members": 3, "settlement": null }
// 最后一个人确认后 settlement 非空，并通过 Realtime 推给所有成员
```
### GET `/api/trips/:tripId/settlement?scope=daily&date=2026-10-02`
```json
→ 200 { "net_balances": { "u1": 8000, "u2": -12000, "u3": 4000 },
        "transfers": [ { "from":"u2","to":"u1","amount_cents":8000,
                         "to_payment_note":"支付宝：13800001234",
                         "alipay_scheme":"alipays://platformapi/startapp?..." },
                       { "from":"u2","to":"u3","amount_cents":4000,
                         "to_payment_note":null, "alipay_scheme":null } ] }
```
**不变量（写进测试）：** `len(transfers) <= member_count - 1`，且 `sum(net_balances.values()) == 0`。

> `alipay_scheme` 是**可选字段**：收款人 `profiles.payment_note` 为空时为 `null`。
> 它只是一个 `alipays://` URL scheme 字符串，**不调用任何支付接口、不代表任何资金动作**。
> iOS 端拿到 `null`（或 `canOpenURL` 返回 false）时不显示跳转按钮，降级为「复制金额和收款人」。

## 系统
- `GET /health` → `{"status":"ok","version":"..."}`
- `GET /api/agent/runs/:runId` → 生成任务状态轮询

## 错误响应
```json
{ "error": { "code": "PROVIDER_TIMEOUT", "message": "...", "retriable": true } }
```
| code | HTTP | 含义 |
|---|---|---|
| `UNAUTHENTICATED` | 401 | JWT 无效 |
| `NOT_TRIP_MEMBER` | 403 | 非本 trip 成员 |
| `INVALID_CODE` | 404 | 邀请码不存在 |
| `INVALID_EXPENSE` | 422 | 批量录入里有一笔不合法，整批回滚，带 `failed_index` |
| `PROVIDER_TIMEOUT` | 504 | 外部数据源超时，可重试 |
| `LLM_UNAVAILABLE` | 503 | 三个模型全挂，走缓存降级 |
| `BUDGET_INFEASIBLE` | 422 | 预算低到排不出行程，返回最低可行预算 |
