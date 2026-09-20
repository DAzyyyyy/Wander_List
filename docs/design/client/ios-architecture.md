# Wander List — iOS 架构

> ⚠️ **技术栈已变更**：Task 0.1 后期决定改用 **React Native + Expo（Expo Go）**，不再用下面写的原生 SwiftUI 方案。分层思路（Core / Features 边界、网络层职责、Realtime 订阅方式）依然适用，仅语言和具体 API 需要按 RN/Expo 等价物替换（见 `ios/README.md`）。这篇文档等 Task 1.1 实际搭建时再重写，目前只作分层参考，不要照抄下面的 Swift 代码。
>
> `Core/DesignSystem` 已经在 Task 0.4 按 RN 组件搭起来了（`ios/src/core/design-system/`），预览方式是 **Expo（`npx expo start --web` 或 Expo Go）**，不是 Xcode Preview——下面 `Core/` 目录树里写的 `.swift` 文件名只是分层参考，实际文件是 `.tsx`。

## 技术栈（旧，原生 SwiftUI 方案，待重写）
- SwiftUI + Swift Concurrency（`async/await`，不用 Combine）
- `@Observable` ViewModel（iOS 17+），不用 `ObservableObject`
- MapKit（地图与 route）、EventKit（导出日历）
- Supabase Swift SDK（Auth + Realtime + PostgREST）
- SwiftData 本地缓存（离线可看已生成的行程）

最低支持 **iOS 17**。比赛不需要兼容老系统，别浪费时间。

## 分层
```
ios/WanderList/
├── App/              WanderListApp.swift, RootRouter.swift
├── Core/
│   ├── Network/      APIClient.swift, Endpoints.swift, ErrorCode.swift
│   ├── Supabase/     SupabaseService.swift（单例，Environment 注入）
│   ├── Models/       全部 Codable，A 单独维护 ← 其他人不要改
│   └── DesignSystem/ Colors, Typography, WLButton, WLCard, WLTag, WLAmountRow
├── Features/
│   ├── Auth/         A
│   ├── Onboarding/   A
│   ├── Home/         A
│   ├── TripInput/    A
│   ├── Itinerary/    A   ← 卡片、地图、replan、日历导出
│   ├── Rankings/     A
│   ├── PriceCompare/ D
│   ├── Expenses/     D   ← 账单录入、当日确认、结算结果
│   └── Members/      D
└── Resources/
```

> **分工边界规则：** `Core/` 全部归 A。D 只在 `Features/PriceCompare|Expenses|Members` 下建文件，
> 需要新组件时提 PR 到 `Core/DesignSystem/` 并 @ A review。这样四个人不会在同一个文件上冲突。

## 网络层
```swift
actor APIClient {
    private let session = URLSession.shared
    func send<T: Decodable>(_ endpoint: Endpoint) async throws -> T {
        var req = URLRequest(url: endpoint.url)
        req.httpMethod = endpoint.method
        if let token = await SupabaseService.shared.accessToken {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        req.httpBody = endpoint.body
        let (data, resp) = try await session.data(for: req)
        guard let http = resp as? HTTPURLResponse else { throw APIError.transport }
        guard (200..<300).contains(http.statusCode) else {
            throw APIError.server(try JSONDecoder.wl.decode(ErrorEnvelope.self, from: data).error)
        }
        return try JSONDecoder.wl.decode(T.self, from: data)
    }
}
```
- 日期统一 `.iso8601`，金额一律 `Int`（分），**前端绝不做浮点运算**
- 401 → 自动刷新一次 session，失败才登出

## 状态管理
```swift
@Observable final class ItineraryViewModel {
    private(set) var days: [DaySchedule] = []
    private(set) var phase: Phase = .idle   // idle | generating | ready | failed

    func generate(tripID: UUID) async { ... }
    func replan(itemID: UUID, reason: String) async {
        // 乐观更新：先把卡片置灰 + 转圈，成功后只替换受影响的 item
    }
}
```

## Realtime
生成是异步的，iOS 订阅 `itinerary_items` 的 INSERT 来驱动"生成中 → 卡片出现"的动画：
```swift
let channel = supabase.channel("trip:\(tripID)")
for await _ in channel.postgresChange(InsertAction.self, table: "itinerary_items") {
    await reload()
}
```
分账结算同理，订阅 `settlements` 的 INSERT。

## 日历导出（EventKit）
```swift
let store = EKEventStore()
try await store.requestWriteOnlyAccessToEvents()   // iOS 17 的新 API，别用旧的 requestAccess
// 为这个 trip 建一个独立 EKCalendar，方便用户一键删除
```
`Info.plist` 需要 `NSCalendarsWriteOnlyAccessUsageDescription`。**漏了会直接崩溃，不是报错。**

## 离线缓存
SwiftData 存 `CachedItinerary`，进入行程页先渲染缓存再拉新。现场网络不稳时这是救命的。

## 测试
- Provider/算法相关的逻辑在后端，iOS 只测：金额格式化、日期跨时区、分账展示
- UI 不写自动化测试，比赛周期不值得
