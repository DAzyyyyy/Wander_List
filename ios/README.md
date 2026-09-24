# ios

React Native + Expo App，A 主导（D 在对应 Features 目录下开发，见根 README）。

Phase 0 只要求空项目能跑起来。页面结构、Supabase 接入在 Task 1.1 建。

用 [Expo Router](https://docs.expo.dev/router/introduction/)（文件系统路由），`src/app/` 下每个文件对应一个页面。虽然目录叫 `ios/`，本质是跨平台的 Expo 项目，但产品范围只做 iOS（见 `docs/design/README.md`），Android/Web 只是顺手能跑、不是交付目标。

## 本地跑 hello world

1. 手机装 **Expo Go**（App Store 搜索）
2. 电脑和手机连同一个 WiFi
3. ```bash
   cd ios
   npm install
   cp .env.example .env   # 填 B 发的 SUPABASE_URL / ANON_KEY
   npm start
   ```
4. 终端里会出二维码，iPhone 用系统相机扫（不是用 Expo Go 里的扫码），会跳转打开 Expo Go，应该看到 "Wander List" 欢迎页
5. 连不上就用隧道模式：`npx expo start --tunnel`

## 目录与架构

见 [`docs/design/client/ios-architecture.md`](../docs/design/client/ios-architecture.md)。首页有「连通性自检」入口，可以确认 Supabase 和后端能不能连上。

装依赖用 `npx expo install <pkg>`，不要直接 `npm install <pkg>`，前者会自动挑跟当前 Expo SDK 兼容的版本。
