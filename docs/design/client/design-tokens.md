# Wander List — 设计 Token 草案

> Task 0.4 输出物之一。**状态：已定稿（颜色方向）**——A/D 已拍板：**蓝色主题色 + 浅色背景**（不做深色主题，第 6 节开放项 1 已解决）。Figma 和 `Core/DesignSystem`（RN 组件）都按这份走，不要各画各的。字号/`type.amount` 那两条开放项（第 6 节 2、3）还没拍板，实际排版时再确认。
>
> 技术栈是 React Native + Expo（见 [ios-architecture.md](ios-architecture.md) 顶部说明），所以下面每组 token 都配了一份可以直接抄进 `ios/src/core/design-system/tokens.ts` 的值，实现时不用重新拍脑袋。

## 1. 主色 Colors

> **v2 改版说明**：团队反馈要求主色和 `Wander List` 效果图（营销 Hero 图，深蓝紫渐变风格）统一，**原珊瑚橙 `#FF6B4A` 方案已替换**。下面色值是从效果图里实际取色（选中 tab、AI 按钮渐变圆点、卡片底色等）得到的，不是重新拍脑袋。原方案见文末改版记录。

选型思路：效果图整体是深藏青蓝背景 + 蓝紫渐变高光，**主色改用效果图里选中 Tab / AI 入口用的靛蓝紫 `#4F6BFF`**，配一个更浅的天蓝作渐变搭档，用在按钮、"AI 生成"入口这类需要强调"agent 在工作"的地方。语义色维持独立：`screens.md` 明确要求"🎫需提前购票 / 📅需提前预定"角标**红色高亮、要显眼**，结算页是**绿收红付**，这两处红/绿不能被主色抢注意力，所以继续和主色分开定义。

| Token | 值 | 用途 |
|---|---|---|
| `color.primary` | `#4F6BFF` 靛蓝紫 | 主按钮、选中态（节奏卡片/兴趣 tag）、Tab 高亮、国内/国外入口卡片强调 |
| `color.primaryPressed` | `#3B52E0` | 主按钮按下态 |
| `color.primarySoft` | `#E9ECFF` | 主色浅底（选中卡片背景、badge 底色） |
| `color.primaryGradientFrom` | `#4E91FE` 天蓝 | 渐变起点：`Plan with AI` 类入口、生成中动效、AI 头像圆点 |
| `color.primaryGradientTo` | `#4F6BFF` 靛蓝紫 | 渐变终点，和 `color.primary` 共用，保证渐变收尾处和普通主色一致 |
| `color.ink` | `#1A1A2E` | 一级文字 |
| `color.inkSecondary` | `#6B6B7A` | 二级文字（时段、通勤方式、caption） |
| `color.inkTertiary` | `#A6A6B3` | 三级文字（占位符、空态文案） |
| `color.bg` | `#FFFFFF` | 页面背景 |
| `color.bgMuted` | `#F4F7FE` 浅蓝紫灰 | 卡片外底色、列表分隔区块（原 `#F7F7FA` 中性灰改成带一点主色倾向，呼应效果图卡片底色） |
| `color.border` | `#EDEDF2` | 卡片描边、分割线（配合阴影，不做重边框） |
| `color.danger` | `#FF3B30` | 🎫/📅 角标、删除操作、结算页"付"金额 |
| `color.dangerSoft` | `#FFEBE9` | danger 浅底 |
| `color.success` | `#2FB380` | 结算页"收"金额、确认态（✅ 已确认 N/3 人） |
| `color.successSoft` | `#E6F7EF` | success 浅底 |
| `color.warning` | `#FFB020` | 待处理/生成中提示（非红非绿的中间态） |

```ts
// ios/src/core/design-system/tokens.ts
// v3 水墨主题：石板蓝灰 + 米色纸张底。surface 是卡片/弹层/输入框底色，比页面 bg 亮一档。
export const colors = {
  primary: '#5B6F80',
  primaryPressed: '#485A69',
  primarySoft: '#E2E8ED',
  primaryGradientFrom: '#7D909F',
  primaryGradientTo: '#5B6F80',
  ink: '#2A2F36',
  inkSecondary: '#6D7076',
  inkTertiary: '#A29E96',
  bg: '#F6F1E9',
  surface: '#FCFAF6',
  bgMuted: '#EEE8DD',
  border: '#E3DCCF',
  danger: '#C4604C',
  dangerSoft: '#F6E2DC',
  success: '#5E8C6A',
  successSoft: '#E1EDE4',
  warning: '#D9A441',
  white: '#FFFFFF',
} as const;
```

> **v3 改版（UI 更新）**：主题色从靛蓝紫改为水墨风的石板蓝灰，页面背景改米色；卡片等浮起的面用新增的 `color.surface`。上方表格里的色值以这段代码为准。底部导航栏新增 首页 / 行程 / 收藏 三个 tab，行程详情等页面盖住 tab 栏。

> **范围已拍板**：效果图本身是**深藏青背景**的营销 Hero 图，但 A/D 已确认 App 实际界面**不跟着做深色主题**——沿用 `screens.md` 的浅色 UI（白底卡片），只把"主色"从橙换成了效果图里的蓝紫色。下面所有组件实现都按"浅色背景 + 蓝色主题色"走。

## 2. 圆角 Radius

卡片是核心视觉（行程卡片、比价结果行、账单行），统一走大圆角、友好圆润的风格。

| Token | 值 | 用途 |
|---|---|---|
| `radius.sm` | 8 | 输入框、小按钮、金额输入框 |
| `radius.md` | 12 | 列表行（比价结果行、账单条目、成员行） |
| `radius.lg` | 16 | 卡片（`WLCard`、行程卡片、预算预览卡） |
| `radius.pill` | 999 | 标签/角标（`WLTag`、🎫/📅 badge、兴趣多选 tag） |

## 3. 间距 Spacing（8pt 网格）

| Token | 值 |
|---|---|
| `space.xs` | 4 |
| `space.sm` | 8 |
| `space.md` | 16 |
| `space.lg` | 24 |
| `space.xl` | 32 |
| `space.xxl` | 40 |

规则：卡片内边距固定 `space.md`（16）；卡片之间、section 之间用 `space.lg`（24）；页面左右边距 `space.md`（16）。不额外发明中间值。

## 4. 字号 Typography（四档，定死）

| Token | 字号 / 行高 | 字重 | 用途 |
|---|---|---|---|
| `type.title` | 28 / 34 | Bold | 页面级标题（"早上好，{name}"、结算结果页大标题） |
| `type.heading` | 20 / 26 | Semibold | 卡片标题（景点名、Section 标题、"3 人中已确认 2 人"） |
| `type.body` | 16 / 22 | Regular | 正文、表单、列表主要内容 |
| `type.caption` | 13 / 18 | Regular | 辅助信息（时段/通勤时长、时间戳、空态文案、支付宝备注说明） |

补充：金额展示（`WLAmountRow`、快速记账大字号输入）单独用 `type.amount`（24 / 30，Semibold，等宽数字 `fontVariant: ['tabular-nums']`），不算在四档正文体系里，因为它是数字专用、不是内容层级。

```ts
export const typography = {
  title:   { fontSize: 28, lineHeight: 34, fontWeight: '700' },
  heading: { fontSize: 20, lineHeight: 26, fontWeight: '600' },
  body:    { fontSize: 16, lineHeight: 22, fontWeight: '400' },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: '400' },
  amount:  { fontSize: 24, lineHeight: 30, fontWeight: '600', fontVariant: ['tabular-nums'] },
} as const;
```

## 5. 卡片样式 Card

对应 `WLCard`，是整个 app 出现频率最高的组件（行程卡片、预算预览卡、节奏选择卡、比价结果卡）。

- 背景 `color.bg`，圆角 `radius.lg`（16），内边距 `space.md`（16）
- 不用重边框，用极浅阴影：`shadowColor: '#1A1A2E', shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: {0,4}`（Android 用 `elevation: 3`）
- 封面图（行程卡片用）：16:9，仅顶部两角圆角，与卡片圆角一致
- 角标（🎫需提前购票 / 📅需提前预定）：`radius.pill`、`color.dangerSoft` 底 + `color.danger` 字，绝对定位卡片左上角，**不能被封面图盖住**
- 选中态（节奏卡片 Step 1）：边框变 `color.primary` 2px + 背景 `color.primarySoft`，不额外加勾选图标，保持低保真阶段的简洁
- 卡片间距：横滑卡片间 `space.sm`（8），纵向列表卡片间 `space.md`（16）

## 6. 待 A + D 拍板的开放项

草案里我先按经验值定了，但这几个是主观选择，过一遍时重点确认：

1. ~~App 要不要跟效果图一样做深色主题~~ **已拍板：不做，浅色背景 + 蓝色主题色**（见上方"范围已拍板"）。
2. **字号是否够用**：四档定死是任务要求，但 Step 2 兴趣多选 tag、Profile 设置里的小字说明这些"更小的辅助文字"目前也塞进了 `caption`（13号），如果实际排版发现挤，两人现场看要不要接受，而不是偷偷加第五档。
3. **`type.amount` 算不算破例**：任务只说"字号四档"，我把金额单独拎出来是因为它是数字展示、不是内容层级，但这个理由需要 A/D 都认可，不然验收时容易被挑"你这是五档"。

## 7. 改版记录

| 版本 | 改动 | 原因 |
|---|---|---|
| v1 | 主色珊瑚橙 `#FF6B4A` | 首版草案，"旅行/温暖"调性 |
| v2（当前） | 主色改靛蓝紫 `#4F6BFF`，新增 `primaryGradientFrom/To`，`bgMuted` 改带蓝紫倾向的 `#F4F7FE` | 团队反馈要求和效果图（Hero 营销图）统一色调；色值从效果图实际取色，非拍脑袋 |
