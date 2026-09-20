# ios

SwiftUI App，A 主导（D 在 `Features/PriceCompare|Expenses|Members` 下开发，见根 README）。

Phase 0 只要求空项目能跑起来。`App/ Core/ Features/ Resources/` 四层结构、Supabase SPM 接入在 Task 1.1 建（见 `docs/design/client/ios-architecture.md`）。

## 本地跑 hello world

1. 用 Xcode 16+ 打开 `WanderList.xcodeproj`
2. 选一个 iOS 17+ 模拟器，`Cmd+R` 运行，应该看到 "Wander List" 欢迎页
3. 首次打开如果 Signing 报错，把 Signing & Capabilities 里的 Team 换成自己的开发者账号（`CODE_SIGN_STYLE` 已经是 Automatic，模拟器运行不需要真机证书）

`Secrets.xcconfig.example` 是 Task 1.1 接 Supabase 用的模板，跑 hello world 阶段不用管它；到时复制一份改名 `Secrets.xcconfig`（已在 `.gitignore`，不会提交）。
