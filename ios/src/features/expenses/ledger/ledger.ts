// 账本页（/trips/[tripId]/expenses）的纯逻辑：行程每天的日期、按天汇总账单、默认选哪天。
// 单独放出来是为了能写单测，页面里只管取数和渲染。
import type { ExpenseCategory } from '@/features/expenses/entry/api';

export type LedgerExpense = {
  id: string;
  expense_date: string; // YYYY-MM-DD
  category: ExpenseCategory;
  title: string;
  amount_cents: number;
  payer_id: string;
  created_at: string;
};

export type LedgerDay = {
  date: string; // YYYY-MM-DD
  dayIndex: number; // 行程第几天（1 起）；行程日期之外记的账为 0
  expenses: LedgerExpense[];
  totalCents: number;
  confirmed: number; // 这天已确认账单的人数
  settled: boolean; // 这天的结算是否已经生成（所有人确认后自动生成）
};

export const CATEGORY_EMOJI: Record<ExpenseCategory, string> = {
  food: '🍜',
  transport: '🚕',
  ticket: '🎫',
  lodging: '🏨',
  shopping: '🛍',
  other: '🧾',
};

function parseDate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function formatDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** 行程从第一天到最后一天的所有日期（含首尾）。日期不合法或结束早于开始时返回空数组。 */
export function tripDates(startDate: string, endDate: string): string[] {
  const start = parseDate(startDate);
  const end = parseDate(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return [];
  const out: string[] = [];
  for (let d = start; d <= end && out.length < 60; d = new Date(d.getTime() + 86_400_000)) {
    out.push(formatDate(d));
  }
  return out;
}

/** 「12月23日」 */
export function shortDateLabel(iso: string): string {
  const d = parseDate(iso);
  return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日`;
}

/**
 * 按天汇总：行程里的每一天都有一项（没记账也有，方便提前记），
 * 行程日期之外记的账（比如出发前订的票）按日期排在后面，dayIndex 为 0。
 */
export function buildLedgerDays(
  dates: string[],
  expenses: LedgerExpense[],
  confirmations: { bill_date: string }[],
  settledDates: string[],
): LedgerDay[] {
  const byDate = new Map<string, LedgerExpense[]>();
  for (const e of expenses) {
    const list = byDate.get(e.expense_date) ?? [];
    list.push(e);
    byDate.set(e.expense_date, list);
  }
  const confirmedCount = new Map<string, number>();
  for (const c of confirmations) confirmedCount.set(c.bill_date, (confirmedCount.get(c.bill_date) ?? 0) + 1);
  const settled = new Set(settledDates);

  const extra = [...byDate.keys()].filter((d) => !dates.includes(d)).sort();
  return [...dates, ...extra].map((date) => {
    const list = (byDate.get(date) ?? []).slice().sort((a, b) => a.created_at.localeCompare(b.created_at));
    return {
      date,
      dayIndex: dates.indexOf(date) + 1,
      expenses: list,
      totalCents: list.reduce((sum, e) => sum + e.amount_cents, 0),
      confirmed: confirmedCount.get(date) ?? 0,
      settled: settled.has(date),
    };
  });
}

/**
 * 打开账本时默认选哪天：从行程页带过来的第几天优先；
 * 否则今天在行程里就选今天；都不是就选第一天。
 */
export function defaultLedgerDate(days: LedgerDay[], requestedDayIndex: number | null, today: string): string | null {
  if (days.length === 0) return null;
  if (requestedDayIndex !== null) {
    const hit = days.find((d) => d.dayIndex === requestedDayIndex);
    if (hit) return hit.date;
  }
  if (days.some((d) => d.date === today)) return today;
  return days[0].date;
}
