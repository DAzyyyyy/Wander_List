import { EN_TRANSLATIONS } from './translations.generated';

export type AppLanguage = 'zh' | 'en';

const MANUAL_TRANSLATIONS: Record<string, string> = {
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

export function translateText(source: string, language: AppLanguage): string {
  if (language === 'zh' || !/[\u3400-\u9fff]/.test(source)) return source;
  const trimmed = source.trim();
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
