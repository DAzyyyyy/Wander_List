# Phase 1 — Foundation

**目标：** 登录能用、App 壳能跑、后端能部署、CI 能过。这一阶段结束后 A/B/C/D 四条线正式并行。

**前置：** Phase 0 全部出口检查通过。

---

## A — iOS 骨架

### Task 1.1 — 项目结构与 Supabase 接入 `feature/p1-ios-skeleton`
- Xcode 17，最低 iOS 17，SPM 引入 `supabase-swift`
- 建 `App/ Core/ Features/ Resources/` 四层（见 `docs/design/client/ios-architecture.md`）
- `SupabaseService` 单例 + Environment 注入
- `APIClient` actor：JWT 注入、ISO8601 日期、统一错误解码
- `ErrorCode` enum 对齐 `api.md` 的错误码表，写好中文文案映射

### Task 1.2 — 登录 / 注册 `feature/p1-auth`
- 邮箱密码注册、登录、登出
- `RootRouter`：订阅 `authStateChanges`，三分支路由
  ```
  未登录        → AuthView
  已登录未 onboard → OnboardingView   （判断依据：profiles.pace 是否被改过 / 加一个 onboarded 标志）
  已登录已 onboard → MainTabView
  ```

### Task 1.3 — Pre-onboarding 问卷 `feature/p1-onboarding`
三步问卷（节奏 / 兴趣 / 住宿+忌口）→ PATCH profiles。
节奏卡片要做得好看，**这是用户打开 App 的第一个印象，也是 demo 视频的第一个镜头**。

### Task 1.4 — Home + Profile `feature/p1-home-profile`
- Home：问候语（按 hour 切换）、国内/国外两个入口、进行中 trip 列表（先接 mock）
- Profile：所有 onboarding 选项可改

### Task 1.5 — DesignSystem 组件库 `feature/p1-design-system`
`WLCard` / `WLButton` / `WLTag` / `WLAmountRow` / `WLEmptyState` / `WLLoadingState`。
基础四件（`WLCard`/`WLButton`/`WLTag`/`WLAmountRow`）Task 0.4 已经建好在 `ios/src/core/design-system/`，这里补齐 `WLEmptyState`/`WLLoadingState`。
**技术栈是 React Native + Expo，不是 SwiftUI**：组件写成 `.tsx`，用 `ios/src/app/design-system.tsx` 这个 Expo Router 页面预览（`npx expo start --web`），不是 Xcode Preview，D 要照着用。

**A 的验收：** 注册 → 问卷 → Home 全流程真机跑通，杀掉 App 重开仍是登录态。

---

## B — 后端与部署

### Task 1.6 — FastAPI 骨架 + JWT 中间件 `feature/p1-backend-skeleton`
```python
app = FastAPI()
app.include_router(trips_router, prefix="/api")
app.include_router(search_router, prefix="/api")
# agent 的 router 由 C 挂进来，同一个服务
```
- `current_user` 依赖：验 Supabase JWT（见 `docs/design/auth/authentication.md`）
- 统一异常处理器输出 `{"error":{"code","message","retriable"}}`
- `GET /health`

### Task 1.7 — Cloud Run 部署 + CI/CD `feature/p1-deploy`
- Dockerfile（python:3.12-slim，`uv` 装依赖）
- GitHub Actions：PR 跑 lint + pytest；merge `main` → build → deploy
- region `asia-east1`，**`--min-instances=1`**
- Secret Manager 挂进环境变量

### Task 1.8 — Trips CRUD `feature/p1-trips-api`
`POST /api/trips`（含邀请码生成）、`PATCH /api/trips/:id/base`、`join_trip_by_code` RPC 接通。

**B 的验收：** 从本地 curl 打到线上 Cloud Run，能建出一个 trip 并在 Supabase Studio 里看到行；A 用真 URL 替换 mock 后 Home 页仍正常。

---

## C — Agent 服务打底

### Task 1.9 — LLM 客户端与模型路由 `feature/p1-llm-router`
```python
class LLMRouter:
    async def complete(self, messages, *, json_mode=False) -> str:
        for tier in ("primary", "fallback", "backup"):
            try:
                return await self._call(tier, messages, json_mode, timeout=8)
            except (Timeout, APIError) as e:
                log.warning("llm_tier_failed", tier=tier, err=str(e))
        raise LLMUnavailable()
```
- 三家 key 配好，各写一个 smoke test
- `prompts/` 目录 + 版本号机制

### Task 1.10 — 硬编码单城生成跑通 `feature/p1-hardcoded-plan`
**不接 Provider**，用手写的 15 个成都 POI 的 JSON 当候选，跑通
`cluster_by_geo → schedule_days → format_output`，产出 3 天行程写进 DB。

**这个 task 的意义：** 让 C 在 B 的 Provider 还没好之前就能验证排期算法，同时给 A 提供真实数据结构。

**C 的验收：** `POST /api/itinerary/generate` 对成都返回 3 天 × 3 景点的结构，开放时间不冲突。

---

## D — 分账线打底

### Task 1.11 — 本地通知 + 转账 scheme 封装 `feature/p1-notify-and-scheme`

**不申请任何支付相关账号、不接任何支付 API**（见 `docs/design/README.md` 的 D3）。这个 task 就两件小事：晚上能提醒用户记账，结算后能一键跳到支付宝转账页。

**1）每日记账提醒（`UNCalendarNotificationTrigger`）**
```swift
let content = UNMutableNotificationContent()
content.title = "今天的行程结束啦"
content.body  = "记一下今天花了多少？"
content.sound = .default

var date = DateComponents()
date.hour   = reminderTime.hour     // 来自 profiles.daily_reminder_time，默认 21:00
date.minute = reminderTime.minute
let trigger = UNCalendarNotificationTrigger(dateMatching: date, repeats: true)
```
- 启动时 `requestAuthorization(options: [.alert, .sound, .badge])`，用户拒绝也不能崩，静默降级成 trip 页的「记今天的账」按钮
- **改时间要先清再排**：`removePendingNotificationRequests` → 按新的 `daily_reminder_time` 重排，否则会出现两个提醒
- 只在 trip 的 `start_date … end_date` 之间提醒；`repeats: true` 的日历触发器要在行程结束时取消
- 点通知 → deep link 到「今日快速记账」页（`userInfo` 里带 `trip_id`）

**2）`alipays://` scheme 生成函数**
```swift
enum AlipayTransfer {
    /// 纯字符串拼接，不调用任何支付接口，不代表任何资金动作
    static func scheme(paymentNote: String, amountCents: Int) -> URL? { ... }
}
```
- 输入是收款人的 `profiles.payment_note` + 金额；`payment_note` 为空 → 返回 `nil`
- 金额一律从 `Int`（分）格式化，**不做任何浮点运算**

**3）`canOpenURL` 检测与复制降级**
```swift
if let url = AlipayTransfer.scheme(...), UIApplication.shared.canOpenURL(url) {
    UIApplication.shared.open(url)
} else {
    UIPasteboard.general.string = "转给 \(name) ¥\(amountText)"   // toast：已复制，去支付宝粘贴
}
```

**4）`Info.plist` 的 `LSApplicationQueriesSchemes` 加 `alipay`** — **不加 `canOpenURL` 永远返回 false**，会让所有真机都走降级分支，很容易误判成"代码写错了"。这一条和 Phase 4 的 deep link 白名单是同一个数组，合并维护。

### Task 1.12 — 最少转账算法 + 单元测试 `feature/p1-settle-algo`
**先写算法，后写 UI。** 算法是纯函数，不依赖任何 UI 和网络，现在就能写完写透。

```typescript
type Balance = { userId: string; net: number };   // 正=应收，负=应付

export function minimalTransfers(balances: Balance[]): Transfer[] {
  const creditors = balances.filter(b => b.net > 0).sort((a,b) => b.net - a.net);
  const debtors   = balances.filter(b => b.net < 0).sort((a,b) => a.net - b.net);
  const out: Transfer[] = [];
  let i = 0, j = 0;
  while (i < creditors.length && j < debtors.length) {
    const amt = Math.min(creditors[i].net, -debtors[j].net);
    out.push({ from: debtors[j].userId, to: creditors[i].userId, amountCents: amt });
    creditors[i].net -= amt;
    debtors[j].net   += amt;
    if (creditors[i].net === 0) i++;
    if (debtors[j].net === 0) j++;
  }
  return out;
}
```

**必须覆盖的测试用例：**
| 用例 | 期望 |
|---|---|
| 3 人均摊 1 笔 | 2 笔转账 |
| 3 人各付一笔且恰好抵消 | 0 笔转账 |
| 5 人 12 笔混合 | ≤ 4 笔，且 `sum(net) == 0` |
| 金额除不尽（100 分 / 3 人） | 34+33+33，总和恰为 100 |
| 有人全程没消费 | 该人不出现在 transfers 里 |
| 单人 trip | 返回空数组，不报错 |

> 贪心解**不保证全局最少**（最优解是 NP-hard 的子集和问题），但保证 ≤ n-1 笔。
> **答辩时要主动说明这一点**——说得出复杂度边界比假装最优更让评委信服。

**D 的验收：** `npm test` 全绿；真机上把提醒时间改成两分钟后，通知准点弹出并能点进记账页；点转账按钮能跳起支付宝转账页（未装支付宝时成功复制金额和收款人）。通知截图 + 跳转录屏 + 算法测试报告发群里。

---

## Phase 1 出口检查
- [ ] 真机：注册 → 问卷 → Home
- [ ] Cloud Run 线上 `/health` 返回 200，CI 绿
- [ ] `POST /api/itinerary/generate` 对硬编码成都返回合法行程
- [ ] 分账算法 6 个用例全过
- [ ] **第一次周四联调**：A 用线上 API 建一个 trip，B 在 Studio 看到，C 对它生成行程
