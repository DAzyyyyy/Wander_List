// 总预算滑杆的刻度：整数元，提交时再 ×100 转分。
// 用平方曲线映射，低预算段更细（几千块时 100 元一档），高预算段粗一点（1 万以上 1000 元一档）。

export const BUDGET_MIN_YUAN = 500;
export const BUDGET_MAX_YUAN = 100_000;

function roundToStep(yuan: number): number {
  const step = yuan < 10_000 ? 100 : 1000;
  return Math.round(yuan / step) * step;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** 滑杆位置（0–1）→ 预算（元） */
export function ratioToBudget(ratio: number): number {
  const r = clamp(ratio, 0, 1);
  const raw = BUDGET_MIN_YUAN + (BUDGET_MAX_YUAN - BUDGET_MIN_YUAN) * r * r;
  return clamp(roundToStep(raw), BUDGET_MIN_YUAN, BUDGET_MAX_YUAN);
}

/** 预算（元）→ 滑杆位置（0–1） */
export function budgetToRatio(yuan: number): number {
  const v = clamp(yuan, BUDGET_MIN_YUAN, BUDGET_MAX_YUAN);
  return Math.sqrt((v - BUDGET_MIN_YUAN) / (BUDGET_MAX_YUAN - BUDGET_MIN_YUAN));
}

/** 默认预算：每人每天 ¥600（国内）/ ¥1500（国外），对齐到滑杆刻度 */
export function suggestedBudget(partySize: number, days: number, overseas: boolean): number {
  const perPersonDay = overseas ? 1500 : 600;
  return clamp(roundToStep(partySize * days * perPersonDay), BUDGET_MIN_YUAN, BUDGET_MAX_YUAN);
}

/** "¥6,000" */
export function formatYuan(yuan: number): string {
  return `¥${yuan.toLocaleString('en-US')}`;
}

/** 人均每天，整数元，向下取整（只做展示） */
export function perPersonPerDay(totalYuan: number, partySize: number, days: number): number {
  return Math.floor(totalYuan / partySize / days);
}
