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
