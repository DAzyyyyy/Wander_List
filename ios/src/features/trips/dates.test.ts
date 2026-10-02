import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, formatDateLabel, formatRangeLabel, monthGrid, parseISODate, toISODate } from './dates';

describe('addDays', () => {
  it('跨月', () => {
    expect(addDays('2026-09-30', 1)).toBe('2026-10-01');
    expect(addDays('2026-10-01', -1)).toBe('2026-09-30');
  });

  it('跨年', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('闰年 2 月', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
  });

  it('3 天行程的结束日 = 开始日 + 2', () => {
    expect(addDays('2026-10-01', 3 - 1)).toBe('2026-10-03');
  });
});

describe('parseISODate / toISODate', () => {
  it('往返不变（本地时区，不会差一天）', () => {
    expect(toISODate(parseISODate('2026-10-01'))).toBe('2026-10-01');
  });
});

describe('formatDateLabel', () => {
  it('带星期', () => {
    expect(formatDateLabel('2026-10-01')).toBe('10月1日 周四');
  });
});

describe('daysBetween', () => {
  it('同一天 0，跨月跨年', () => {
    expect(daysBetween('2026-10-01', '2026-10-01')).toBe(0);
    expect(daysBetween('2026-10-01', '2026-10-04')).toBe(3);
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3);
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
  });
});

describe('monthGrid', () => {
  it('2026 年 10 月 1 日是周四，前面补 4 个空格', () => {
    const cells = monthGrid(2026, 10);
    expect(cells.slice(0, 5)).toEqual([null, null, null, null, '2026-10-01']);
    expect(cells.at(-1)).toBe('2026-10-31');
    expect(cells.filter(Boolean)).toHaveLength(31);
  });

  it('闰年二月', () => {
    expect(monthGrid(2028, 2).filter(Boolean)).toHaveLength(29);
  });
});

describe('formatRangeLabel', () => {
  it('带天数', () => {
    expect(formatRangeLabel('2026-10-01', '2026-10-04')).toBe('10月1日 – 10月4日 · 4 天');
  });
});
