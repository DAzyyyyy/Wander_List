# Wander List — Design Docs

> 项目代号 **Wander List**。支付宝 × 腾讯 AI Agent 创意大赛参赛作品。
> 一句话定位：**一个懂你旅行节奏的 Agent，帮你把行程排好、把钱算清。**

## 产品边界（写死，不要再扩）

**做：**
1. Pre-onboarding 旅游节奏问卷 → Profile
2. 输入（目的地 / 日期 / 预算 / 偏好 / 人数）→ Agent 生成日程 + 预算账单
3. 行程卡片体验：左右滑动、一键修改单个景点、地图 route、导出 iOS 日历
4. 交通 / 酒店比价 → deep link 跳第三方 App 完成支付
5. 同行 AA：每晚提醒手动记账 → 每日账单确认 → 最少转账次数结算 → 推送给 trip 成员

**不做（明确砍掉）：**
- 社交动态 / 朋友圈 / UGC 游记
- 自建支付与资金托管（我们不碰钱，只跳转）
- 任何支付 / 账单类 API 对接（见 D3）
- Android / Web（比赛只交 iOS + demo 视频）
- 真实爬虫（见下）

## 三个架构决策（已定，不再讨论）

### D1 — 不爬携程/飞猪，走 Provider Adapter
反爬会让现场演示崩，评委也一定会问合规。统一抽象成三个接口，按目的地国家切实现：

| 能力 | 国内实现 | 海外实现 |
|---|---|---|
| `POIProvider` | 高德 Web API（POI 搜索 / 周边 / 路径规划） | Google Places API (New) + Routes |
| `FlightProvider` | 携程联盟 / 去哪儿联盟，拿不到 → deep link 跳搜索页 | Amadeus Self-Service（免费额度够用）或 Duffel |
| `HotelProvider` | 携程联盟 / 美团民宿 deep link | Booking.com Affiliate / Amadeus Hotel |
| 地图渲染 | MapKit（国内自动走高德数据） | MapKit |

→ 这是答辩亮点 1：**一套代码双市场**。

### D2 — LLM 用国内直连得通的
OpenAI / Claude 在大陆直连不了，现场必翻车。主模型 **腾讯混元**（比赛加分项），备用 **通义千问 DashScope** + **DeepSeek**。三家都是 OpenAI-compatible，切换只改 `base_url` + `model`。模型路由写在配置里，不散落在代码中。

### D3 — 不接任何支付 API，纯手动记账 + scheme 跳转
**我们一行代码都不调支付类接口。** 理由三条，答辩时主动讲：
- 学生团队没有企业资质，拿不到任何需要审核的支付类接口，与其赶审核不如设计上就不依赖
- 不碰资金：不经手任何一笔钱，不存储任何支付凭证，App 里只有"账目数字"
- 合规更干净：没有资金流，就没有资金安全和数据合规的风险面，评委问到可以一句话答完

落地方案：
- 每天晚上 **21:00**（用户可在 Profile 里改 `daily_reminder_time`）发**本地通知**：「今天的行程结束啦，记一下今天花了多少？」
- 点通知进"今日快速记账"页，**手动连续录入**当天每一笔（金额、分类、标题、谁付的、谁参与分摊），一次录多笔不用退出重进
- 录完点「确认今日账单」→ 写 `daily_bill_confirmations` → 全员确认后触发最少转账次数结算（见 D 的算法）
- 结算结果页每条转账带一个「用支付宝转给 TA」按钮，走 `alipays://` URL scheme 跳转。**URL scheme 是系统能力，不需要任何开发者账号、密钥或审核**；`canOpenURL` 检测不到支付宝时降级为「复制金额和收款人」

→ 这是答辩上的**主动合规点**：不爬虫、不碰资金、不接支付 API，全靠自己的算法和交互取胜。

### D4（补充）— 保留最小 Trip Members
之前决定砍社群，但 AA 分账和"邀请好友共享 plan"都依赖"同行人"。保留 **邀请码加入同一个 trip + 成员列表**，不做任何社交功能。

## 目录

| 文档 | 内容 |
|---|---|
| [auth/authentication.md](auth/authentication.md) | Supabase Auth、JWT 校验、iOS 会话管理 |
| [backend/architecture.md](backend/architecture.md) | 服务拓扑、部署、缓存、密钥管理 |
| [backend/api.md](backend/api.md) | REST API 契约（第一周冻结） |
| [backend/providers.md](backend/providers.md) | Provider Adapter 层接口与各家接入细节 |
| [agent/agent-design.md](agent/agent-design.md) | LangGraph 工作流、约束求解、prompt 与评估集 |
| [client/ios-architecture.md](client/ios-architecture.md) | SwiftUI 分层、网络层、状态管理、组件库 |
| [client/screens.md](client/screens.md) | 全部页面清单与交互规格 |
| [database/schema.md](database/schema.md) | Postgres 表结构 |
| [database/security-rules.md](database/security-rules.md) | RLS 策略 |

## 三个答辩亮点（PPT 就围绕这三个讲）
1. **Provider Adapter 的双市场架构** — 国内外一套 App
2. **LangGraph 约束求解** — 不是"让 LLM 写一段行程"，是地理聚类 + 开放时间 + 预算 + 节奏的真实求解
3. **最少转账次数算法** — n 个人最多 n-1 笔，贪心匹配最大债权/债务人
