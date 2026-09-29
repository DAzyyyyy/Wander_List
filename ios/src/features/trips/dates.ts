// 行程日期都是本地日历日（"2026-10-01"），只在本地时区里加减，不经过 UTC，避免跨时区差一天。

export function toISODate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function parseISODate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(s: string, days: number): string {
  const d = parseISODate(s);
  d.setDate(d.getDate() + days);
  return toISODate(d);
}

export function todayISO(): string {
  return toISODate(new Date());
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

/** "10月1日 周三" */
export function formatDateLabel(s: string): string {
  const d = parseISODate(s);
  return `${d.getMonth() + 1}月${d.getDate()}日 周${WEEKDAYS[d.getDay()]}`;
}

/** 两个日历日之间差几天（end - start），同一天 = 0 */
export function daysBetween(start: string, end: string): number {
  // 用 UTC 零点算，避开夏令时那天只有 23 小时的问题
  const [y1, m1, d1] = start.split('-').map(Number);
  const [y2, m2, d2] = end.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

/** 某月的日历格子，周日开头；月初前面补 null。month 从 1 开始 */
export function monthGrid(year: number, month: number): (string | null)[] {
  const first = new Date(year, month - 1, 1);
  const daysInMonth = new Date(year, month, 0).getDate();
  const cells: (string | null)[] = Array(first.getDay()).fill(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(toISODate(new Date(year, month - 1, d)));
  return cells;
}

/** "10月1日 – 10月4日 · 4 天" */
export function formatRangeLabel(start: string, end: string): string {
  const s = parseISODate(start);
  const e = parseISODate(end);
  return `${s.getMonth() + 1}月${s.getDate()}日 – ${e.getMonth() + 1}月${e.getDate()}日 · ${daysBetween(start, end) + 1} 天`;
}
