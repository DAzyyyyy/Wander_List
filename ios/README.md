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
   npm start
   ```
4. 终端里会出二维码，iPhone 用系统相机扫（不是用 Expo Go 里的扫码），会跳转打开 Expo Go，应该看到 "Wander List" 欢迎页
5. 连不上就用隧道模式：`npx expo start --tunnel`

## 目录

```
ios/
├── src/app/        # expo-router 页面，Task 1.1 起按 docs/design/client/screens.md 建
├── assets/         # 图标、启动图
├── app.json        # App 配置（名字、bundle id、scheme）
└── package.json
```

## 后续（Task 1.1 起）

- `@supabase/supabase-js` + `@react-native-async-storage/async-storage` 接 Supabase
- 环境变量用 `.env` + `EXPO_PUBLIC_` 前缀（Expo 约定这个前缀的变量会打进客户端 bundle），复制 `.env.example` 改名成 `.env`（已在 `.gitignore`，不会提交）
- `npx expo install <pkg>` 装依赖，不要直接 `npm install`——它会自动挑跟当前 Expo SDK 兼容的版本
