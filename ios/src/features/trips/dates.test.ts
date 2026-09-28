import { describe, expect, it } from 'vitest';
import { addDays, formatDateLabel, parseISODate, toISODate } from './dates';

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
