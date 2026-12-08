import { EN_TRANSLATIONS } from './translations.generated';

export type AppLanguage = 'zh' | 'en';

const MANUAL_TRANSLATIONS: Record<string, string> = {
  '注册一个': 'Register',
  '行程邀请码': 'Trip invite code',
  '加入同行旅程': 'Join a trip',
  '向创建者索取 6 位邀请码': 'Ask the trip creator for a 6-character invite code',
  '加入行程': 'Join trip',
  '正在加入…': 'Joining…',
  '扫码加入': 'Scan QR code',
  '需要相机权限': 'Camera access required',
  '授权相机才能扫描同行人分享的邀请码二维码。': 'Allow camera access to scan an invite QR code.',
  '允许访问相机': 'Allow camera access',
  '把邀请码二维码对准框内': 'Position the invite QR code inside the frame',
  '有邀请码？加入同行人的行程': 'Have an invite code? Join a trip',
  '使用邀请码加入行程': 'Join a trip with an invite code',
  '安排三餐': 'Meals',
  '可多选，未选择的餐次不会安排': 'Choose any meals to include in your itinerary.',
  '早餐': 'Breakfast',
  '午餐': 'Lunch',
  '晚餐': 'Dinner',
  '饭点偏好': 'Preferred meal times',
  '早一点': 'Earlier',
  '正常': 'Regular',
  '晚一点': 'Later',
  '灵活': 'Flexible',
  '逐日游玩时间': 'Daily activity hours',
  '工作日和周末分别填写开始与结束时间；留空使用默认时间。': 'Set start and end times for weekdays and weekends, or leave them blank to use the defaults.',
  '工作日开始 HH:MM': 'Weekday start HH:MM',
  '工作日结束 HH:MM': 'Weekday end HH:MM',
  '周末开始 HH:MM': 'Weekend start HH:MM',
  '周末结束 HH:MM': 'Weekend end HH:MM',
  '工作日开始': 'Weekday start',
  '工作日结束': 'Weekday end',
  '周末开始': 'Weekend start',
  '周末结束': 'Weekend end',
  '请成对输入有效时间，且结束时间晚于开始时间': 'Enter a valid start and end time, with the end after the start.',
  '航班时间': 'Flight times',
  '选填，使用目的地当地时间（24 小时制）。抵达后预留 1 小时，出发前预留 1.5 小时。': 'Optional. Use local destination time (24-hour format). Allow 1 hour after arrival and 1.5 hours before departure.',
  '首日抵达时间，例如 14:30': 'Arrival time on day 1, e.g. 14:30',
  '末日出发时间，例如 18:00': 'Departure time on the last day, e.g. 18:00',
  '首日抵达时间': 'Arrival time on day 1',
  '末日出发时间': 'Departure time on the last day',
  '请输入有效时间，格式为 HH:MM': 'Enter a valid time in HH:MM format.',
  '查看建议预算': 'View Suggested Budget',
  '确认预算': 'Confirm Budget',
  '建议总预算': 'Suggested Total Budget',
  '根据目的地类型、人数和天数估算，仅供参考；机票、酒店和景点实际价格可能不同。确认后将按此预算规划行程。': 'This estimate is based on your destination type, group size, and trip length. Actual flight, hotel, and attraction prices may vary. Once confirmed, this budget will be used to plan your itinerary.',
  '如果不合适，可以拖动滑杆调整。': 'Drag the slider to adjust your budget.',
  '预算分配参考': 'Estimated Budget Breakdown',
  '购物与其他': 'Shopping and Other',
  '这是按总预算分配的参考金额，不是实时价格或已确认的花费。提高预算时，新增部分会分配给住宿、餐饮和购物与其他。': 'These estimates show how your total budget is divided. Actual prices and confirmed expenses may differ. Any budget increase is allocated to lodging, food, and shopping and other expenses.',
  '确认预算并生成行程': 'Confirm Budget and Generate Itinerary',
  '返回修改行程信息': 'Back to Edit Trip Details',
  '正在提交…': 'Submitting…',
  '重试生成行程': 'Retry Itinerary Generation',
  '人均每天约': 'Approx. per person per day',
  '午餐 · ': 'Lunch · ',
  '晚餐 · ': 'Dinner · ',
  '早餐 · ': 'Breakfast · ',
  '离线时不能用 AI 修改': 'AI editing is unavailable offline',
  '告诉 AI 怎么改行程': 'Tell AI how to change your itinerary',
  月: 'month',
  日: 'day',
  年: 'year',
  天: 'days',
  人: 'people',
  共: 'Total',
  个: 'items',
  笔: 'entries',
  处: 'places',
  站: 'stop',
  '还没有进行中的行程': 'No active trips yet',
  '选上面的国内或国外，几分钟排好一趟旅行': 'Choose Domestic or International to plan a trip in minutes',
  '还没有未来行程': 'No upcoming trips yet',
  '还有什么想说的': 'Anything else?',
  '行程排好了': 'Your trip is ready',
  '预算预览': 'Budget Overview',
  '消费分类占比': 'Spending Breakdown',
  '消费分类占比扇形图': 'Spending breakdown pie chart',
  '应付': 'Pay',
  '应收': 'Receive',
  '已平账': 'Settled',
  '共享账本 / 记一笔': 'Shared Ledger / Add Expense',
  '共享实时账本 · 保存后同行成员立即可见': 'Shared live ledger · visible to all travelers after saving',
  '记入共享账本': 'Save to Shared Ledger',
  '正在同步…': 'Syncing…',
  '删除这笔消费？': 'Delete this expense?',
  '删除失败，请检查网络后重试': 'Could not delete. Check your connection and try again.',
  '转账清单': 'Transfers',
  '每日记账提醒时间': 'Daily expense reminder',
  '登录邮箱': 'Email',
  '修改偏好选项': 'Edit Preferences',
  '查看地图': 'View Map',
  '查看全部行程': 'View All Trips',
  '还有未结清账单，结算后才能退出': 'Settle outstanding expenses before leaving this trip',
  '生成全程结算': 'Generate Trip Settlement',
  '所有同行人都已确认，结算结果已经生成': 'Everyone has confirmed. The final settlement is ready.',
  '预订链接': 'Booking link',
  '导航': 'Navigate',
  '社群': 'Community',
  '更换头像': 'Change profile photo',
  '点击更换头像': 'Tap to change photo',
  '正在上传…': 'Uploading…',
  '需要相册权限': 'Photo access required',
  '请在系统设置中允许 Wander List 访问照片后再试。': 'Allow Wander List to access your photos in Settings, then try again.',
  '头像上传失败': 'Profile photo upload failed',
  '当前测试版还没有头像原生模块，请安装最新的 development build 后再试。': 'This test build does not include the native photo module yet. Install the latest development build and try again.',
  '图片不能超过 5 MB': 'The image must be under 5 MB',
  '读取图片失败': 'Could not read the image',
  '读取压缩后的头像失败': 'Could not read the compressed profile photo',
  '检查网络后再试一次': 'Check your connection and try again',
  '保存头像失败': 'Could not save profile photo',
  '（已设置提前 2 天提醒）': ' (2-day reminder set)',
  // 账本页（11-28）
  '账本': 'Expenses',
  '记账': 'Expenses',
  '打开账本': 'Open Expenses',
  '正在打开账本…': 'Opening expenses…',
  '账本没加载出来': 'Could not load expenses',
  '账本加载失败': 'Could not load expenses',
  '全部': 'All',
  '全程共': 'Trip total:',
  '人同行': 'travelers',
  '这天还没有记账': 'No expenses for this day yet',
  '记这天的账': 'Add expenses',
  '查看这天结算': 'View day settlement',
  '查看全程结算': 'View trip settlement',
  '所有人确认这天的账单后，会自动算出这天谁该转给谁': 'Once everyone confirms this day, who-owes-whom is worked out automatically',
  '全程结算会把所有天的账合在一起，算出最少的转账次数': 'Trip settlement combines every day and finds the fewest transfers',
  '人已确认': 'confirmed',
  '付款': 'paid',
  '全程结算': 'Trip Settlement',
  '结算': 'Settlement',
  '同行成员': 'Travel Companions',
  '今日快速记账': 'Quick Expenses Today',
  '正在恢复账单…': 'Restoring expenses…',
  '确认今日账单': "Confirm Today's Expenses",
  '确认这天的账单': "Confirm This Day's Expenses",
  '这天': 'This day',
};

function preserveOuterWhitespace(source: string, translated: string): string {
  const leading = source.match(/^\s*/)?.[0] ?? '';
  const trailing = source.match(/\s*$/)?.[0] ?? '';
  return `${leading}${translated}${trailing}`;
}

const ALL_EN_TRANSLATIONS = { ...EN_TRANSLATIONS, ...MANUAL_TRANSLATIONS };

const EN_PARTS = Object.entries(ALL_EN_TRANSLATIONS)
  .filter(([source]) => source.length >= 2)
  .sort(([a], [b]) => b.length - a.length);


function translateDynamic(source: string): string | null {
  let match = source.match(/^共\s*(\d+)\s*天，最多\s*(\d+)\s*天$/);
  if (match) return `${match[1]} ${Number(match[1]) === 1 ? 'day' : 'days'} total · maximum ${match[2]} days`;
  match = source.match(/^对第\s*(\d+)\s*天的安排说点什么…$/);
  if (match) return `Ask about your Day ${match[1]} plans…`;
  match = source.match(/^(\d+(?:\.\d+)?)\s*(小时|分钟|米|公里)$/);
  if (match) {
    const amount = Number(match[1]);
    const units: Record<string, [string, string]> = {
      小时: ['hour', 'hours'], 分钟: ['minute', 'minutes'], 米: ['m', 'm'], 公里: ['km', 'km'],
    };
    return `${match[1]} ${units[match[2]][amount === 1 ? 0 : 1]}`;
  }
  match = source.match(/^(\d+)\s*人$/);
  if (match) return `${match[1]} ${Number(match[1]) === 1 ? 'traveler' : 'travelers'}`;
  match = source.match(/^(.+) · (\d+) 天 · (\d+) 人$/);
  if (match) {
    const [, city, days, travelers] = match;
    return `${translateText(city, 'en')} · ${days} ${days === '1' ? 'day' : 'days'} · ${travelers} ${travelers === '1' ? 'traveler' : 'travelers'}`;
  }
  match = source.match(/^(抵达|离开)\s*(.+)$/);
  if (match) return `${match[1] === '抵达' ? 'Arrive in' : 'Depart from'} ${match[2]}`;
  return null;
}

export function translateText(source: string, language: AppLanguage): string {
  if (language === 'zh' || !/[\u3400-\u9fff]/.test(source)) return source;
  const trimmed = source.trim();
  // Dynamic UI messages are translated before catalog lookup to preserve word order and plurals.
  const dynamic = translateDynamic(trimmed);
  if (dynamic !== null) return preserveOuterWhitespace(source, dynamic);
  const exact = ALL_EN_TRANSLATIONS[trimmed];
  if (exact) return preserveOuterWhitespace(source, exact);

  let output = source;
  for (const [part, translated] of EN_PARTS) {
    if (output.includes(part)) output = output.split(part).join(translated);
  }
  output = output
    .replace(/第\s*(\d+)\s*天/g, 'Day $1')
    .replace(/(\d+)月(\d+)日/g, '$1/$2')
    .replace(/(\d+)\s*天/g, '$1 days')
    .replace(/(\d+)\s*人/g, '$1 travelers')
    .replace(/(\d+)\s*笔/g, '$1 entries')
    .replace(/共\s*(\d+)/g, 'Total $1')
    .replace(/人均/g, 'per person')
    .replace(/约\s*¥/g, 'approx. ¥');
  return output;
}
