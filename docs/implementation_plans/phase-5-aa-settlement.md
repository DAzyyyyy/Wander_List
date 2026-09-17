# Phase 5 — AA 分账

**目标：** 同行人加入 trip → 每晚提醒手动记账 → 全员确认 → 一键算出最少转账 → 跳支付宝转账页。

**前置：** Phase 1 完成即可开始。**D 全程独立推进，不要等行程线。**

> **这条线不接任何支付 API**（理由见 `docs/design/README.md` 的 D3）。所有支出靠用户手动录入，转账只是 `alipays://` URL scheme 跳转。好处是：**没有任何外部审批是这条线的前置**，D 从 Phase 1 结束那天就能一路做到底。

---

## Task 5.1 — Trip Members `feature/p5-members`
- 邀请码生成（6 位大写字母数字，排除易混字符 `0O1I`）
- `join_trip_by_code` RPC 接通
- 成员列表页、退出 trip（**有未结清账单时禁止退出**）
- 分享邀请码：系统分享面板 + 二维码

## Task 5.2 — 单笔录入与分摊 `feature/p5-expense-entry`
**先把"一笔账"做对，5.3 再把它串成"一晚上的账"。**
- 金额（数字键盘，分为单位，展示时格式化）、分类、标题、付款人、参与分摊的人（默认全选）
- 提交 → `POST /api/expenses`，服务端算 `expense_shares`
- **余数规则：** 除不尽时按 `user_id` 字典序给前 k 人各 +1 分，保证 `sum(shares) == amount`。这条写进服务端单元测试
- `source` 只写 `'manual'`（手动录入）或 `'itinerary'`（从行程预估带过来）。**没有第三种来源**

## Task 5.3 — 每日记账提醒 + 快速录入 `feature/p5-daily-entry-confirm`
把"晚上被提醒 → 把今天几笔账一口气记完 → 确认"做成一条不用思考的流水线。这是整个分账线用户唯一需要花力气的地方，**做顺滑了产品才立得住**。

**1）提醒触发**
- `UNCalendarNotificationTrigger`，按 `profiles.daily_reminder_time`（默认 21:00）在 trip 期间每天触发，封装已在 Task 1.11 做好
- 文案：`今天的行程结束啦` / `记一下今天花了多少？`
- 点通知 → 直达「今日快速记账」页，日期默认今天

**2）连续录入多笔**
- 一笔填完点「再记一笔」→ **表单原地清空、金额框自动聚焦，不退出页面、不回列表**
- 付款人和分摊人**沿用上一笔**（连着几笔常常是同一个人付的），要改是一步
- 页面下半：今日已录清单 + 实时累计「今天共 5 笔 / ¥ 862」，每条可左滑改 / 删
- 提交走 `POST /api/expenses/batch`（**整批一个事务**，失败返回 `failed_index`，前端定位到那一笔让用户改，已录的不丢）
- 弱网 / 杀进程要保住草稿：未提交的几笔存本地，重进页面能恢复

**3）确认今日账单**
- 底部主按钮「确认今日账单」→ 提交这批 + `POST /api/expenses/daily-confirm` 写 `daily_bill_confirmations`
- 确认页列出今日全部支出（**全部来自手动录入，没有待导入 / 待匹配的条目**）逐条 ✅ / ✏️ / 🗑
- 顶部进度：「3 人中已确认 2 人」；别人补录一笔通过 Realtime 实时插进来
- 已确认后又有人补录 → 该日确认作废并提示重新确认，**不要让结算基于过期数据算**

## Task 5.4 — 结算触发与计算 `feature/p5-settlement-function`
Supabase Edge Function（TypeScript）：
```
1. 检查该 bill_date 是否全员已确认  → 否则 return
2. 汇总 expenses + expense_shares → 每人 net
3. minimalTransfers(balances)     ← Phase 1 已写好并测过的纯函数
4. 写入 settlements
5. Realtime 广播 → 所有成员的 App 弹出结算结果
```
**不变量断言（写进函数里，失败就报警）：**
- `sum(net_balances) == 0`
- `len(transfers) <= member_count - 1`
- `sum(transfer.amount) == sum(positive nets)`

## Task 5.5 — 结算结果页 `feature/p5-settlement-ui`
- 顶部一句话：**「3 个人、9 笔账，只需要 2 次转账」** ← 算法的展示位，**答辩截图就用这张**
- 中部：每人净收支，绿收红付
- 下部：转账清单，每条一个「用支付宝转给 TA」→ 跳 `alipays://` scheme（Task 1.11 的封装）
- **降级路径必须做**：`alipay_scheme` 为 `null`（收款人没填 `payment_note`）或 `canOpenURL` 为 false → 按钮变「复制金额和收款人」，toast「已复制，去支付宝粘贴」。**真机上没装支付宝是常态，别把它当边缘 case**
- 已完成的转账可标记（本地状态即可，**不做资金确认——我们不经手钱，也没法确认**）

## Task 5.6 — 全程结算 `feature/p5-final-settlement`
行程结束后 `scope='final'` 汇总全部支出算一次总账，生成可分享的图片小结（**朋友会自发传播，这是加分项**）。

## Task 5.7 — Realtime 订阅 `feature/p5-realtime`
iOS 订阅 `expenses` 和 `settlements`：别人记一笔账，你这边列表实时更新。**多人协作的实时感在 demo 里很抓人——用两台手机同屏录。**

---

## Phase 5 出口检查（**用三台真机、三个账号走一遍**）
- [ ] A 建 trip 分享邀请码，B、C 加入
- [ ] 21:00 提醒在三台手机上都准点弹出，点进去落在「今日快速记账」页
- [ ] 三人各记 3 笔账，分摊人数各不相同，**每人的 3 笔是连续录入不退出页面完成的**
- [ ] 三人都确认当日账单 → 三台手机同时弹出结算结果
- [ ] 转账笔数 ≤ 2，金额加总正确到分
- [ ] 点转账按钮能跳起支付宝转账页；未装支付宝的那台成功复制金额和收款人
- [ ] 这一段单独录一个 60 秒视频，是 demo 的第二个高潮
