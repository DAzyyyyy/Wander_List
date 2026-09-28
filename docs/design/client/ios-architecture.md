# Wander List — iOS 架构（React Native + Expo）

> Task 0.1 后期决定改用 **React Native + Expo（SDK 57）**，不再用原生 SwiftUI。本文档在 Task 1.1 按实际搭建结果重写。
> 其他文档（phase 计划、`authentication.md`）里残留的 Swift 名词按下表对应理解：
>
> | 文档里写的 | 实际 |
> |---|---|
> | `SupabaseService` 单例 + Environment 注入 | `src/core/supabase/client.ts` 导出的 `supabase` |
> | `APIClient` actor | `src/core/network/apiClient.ts` 导出的 `api` |
> | `ErrorCode` enum | `src/core/network/errorCodes.ts` |
> | `RootRouter` / `authStateChanges` | `src/app/_layout.tsx` + `supabase.auth.onAuthStateChange`（Task 1.2） |
> | Xcode Preview | `npx expo start --web` 或 Expo Go |
> | `UNCalendarNotificationTrigger` | `expo-notifications` 的 daily trigger |
> | `UIApplication.canOpenURL` / `open` | `Linking.canOpenURL` / `Linking.openURL` |
> | `Info.plist` | `app.json` 的 `expo.ios.infoPlist`（**Expo Go 不生效，要用 development build**） |
> | EventKit | `expo-calendar` |
> | SwiftData 离线缓存 | `expo-sqlite`（kv-store 或表） |

## 技术栈
- React Native 0.86 + Expo SDK 57，TypeScript strict
- **Expo Router**（文件系统路由，`src/app/` 下每个文件是一个页面）
- `@supabase/supabase-js`（Auth + Realtime + PostgREST），会话存在 `expo-sqlite` 提供的 localStorage 里
- 装依赖一律 `npx expo install <pkg>`，它会挑和 SDK 57 兼容的版本
- 最低 iOS 17；Android / Web 只是顺手能跑，不是交付目标（web 只用来预览组件）

## 分层
```
ios/src/
├── app/                 Expo Router 页面（只放路由和页面组装，业务逻辑放 features/）
│   ├── _layout.tsx      根布局：按登录态三路分流（sign-in / onboarding / (app)）
│   ├── (app)/           已登录已做问卷的区域，Stack（不用底部 tab）
│   │   ├── index.tsx    首页，右上角进个人资料
│   │   ├── profile.tsx  个人资料，右上角回首页；preferences / settings 是它的二级页
│   │   └── trips/...    其他页面都 push 在这个 Stack 上
│   ├── design-system.tsx  组件预览页
│   └── dev-check.tsx    Task 1.1 连通性自检页
├── core/                ← 全部归 A，其他人改要提 PR @ A
│   ├── config.ts        读 EXPO_PUBLIC_* 环境变量的唯一入口
│   ├── supabase/        client.ts（单例）、storage.ts / storage.web.ts（会话持久化）
│   ├── network/         apiClient.ts、errorCodes.ts
│   ├── models/          与 supabase/migrations/003_tables.sql 对应的行类型
│   └── design-system/   tokens + WL* 组件
└── features/            按功能分目录，页面用到的 hooks / 组件 / 调用放这里
    ├── auth/  onboarding/  home/  trip-input/  itinerary/  rankings/   ← A
    └── price-compare/  expenses/  members/                             ← D
```

> **分工边界规则：** `core/` 全部归 A。D 只在 `features/price-compare|expenses|members` 下建文件（以及对应的 `src/app/` 路由文件），
> 需要新组件时提 PR 到 `core/design-system/` 并 @ A review。这样四个人不会在同一个文件上冲突。

## 环境变量
`ios/.env`（不进 git，从 `.env.example` 复制）：

| 变量 | 说明 |
|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY` | 找 B 要；anon key 受 RLS 保护，可以打进客户端 |
| `EXPO_PUBLIC_API_BASE_URL` | FastAPI 服务地址，mock 或真后端二选一（见 `.env.example`） |

**永远不要**把 `service_role_key` 放进客户端。改完 `.env` 要重启 `expo start`。

## 数据访问：两条路
- **读**（列 trip、读行程、读账单）→ 直接 `supabase.from(...)`，RLS 保护
- **写 + 需要外部数据的接口**（建 trip、生成行程、比价、记账）→ `api.post(...)` 调 FastAPI，见 `docs/design/backend/api.md`

## 网络层
```ts
import { api, ApiError } from '@/core/network/apiClient';

try {
  const { trip } = await api.post<{ trip: Trip }>('/api/trips', body);
} catch (e) {
  if (e instanceof ApiError) toast(e.userMessage);  // 中文文案来自 errorCodes.ts
}
```
- 自动带 `Authorization: Bearer <supabase JWT>`
- 401 → 刷新一次 session 重试，刷新失败才 `signOut()`（根路由会自动跳回登录页）
- 非 2xx 一律抛 `ApiError { code, status, retriable, userMessage, details }`；网络断开是 `NETWORK_ERROR`（`status = 0`）
- 后端新增错误码时同步加进 `errorCodes.ts`，否则落到 `UNKNOWN`
- 日期统一 ISO8601 字符串，金额一律整数分（`*_cents`），**前端绝不做浮点运算**
- 浏览器（`expo start --web`）调真后端会被 CORS 挡住，真机 / Expo Go 不受影响

## 状态管理
先不引状态管理库。页面状态用 `useState` / `useReducer`，跨页面共享的（当前用户 profile、登录态）用 React Context，放 `features/*/` 下。
```ts
// 乐观更新：先把卡片置灰 + 转圈，成功后只替换受影响的 item
const [phase, setPhase] = useState<'idle' | 'generating' | 'ready' | 'failed'>('idle');
```

## Realtime
生成是异步的，订阅 `itinerary_items` 的 INSERT 来驱动"生成中 → 卡片出现"的动画：
```ts
useEffect(() => {
  const channel = supabase
    .channel(`trip:${tripId}`)
    .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'itinerary_items', filter: `trip_id=eq.${tripId}` },
        () => reload())
    .subscribe();
  return () => { supabase.removeChannel(channel); };
}, [tripId]);
```
分账结算同理，订阅 `settlements` 的 INSERT。**组件卸载时一定要 `removeChannel`**，否则切页面会越订越多。

## 日历导出
`expo-calendar`：为 trip 建一个独立日历，方便用户一键删除。需要在 `app.json` 的 `ios.infoPlist` 里写 `NSCalendarsWriteOnlyAccessUsageDescription`，**漏了会直接崩溃**。

## 离线缓存
用 `expo-sqlite` 存生成好的行程，进入行程页先渲染缓存再拉新。现场网络不稳时这是救命的。

## Expo Go vs development build
日常开发用 Expo Go。以下情况必须换 development build（`expo-dev-client`）：
- 要改 `Info.plist`（`LSApplicationQueriesSchemes` 加 `alipay`、日历权限文案等）——Expo Go 用的是它自己的 Info.plist
- 要测推送 / 通知在后台的真实表现

## 测试
- 纯逻辑（分账算法、金额格式化、日期跨时区）写单元测试
- UI 不写自动化测试，比赛周期不值得
