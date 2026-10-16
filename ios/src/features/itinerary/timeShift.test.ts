import { describe, expect, it } from 'vitest';
import { shiftTime } from './timeShift';

describe('shiftTime', () => {
  it('正负偏移', () => {
    expect(shiftTime('09:00:00', 10)).toBe('09:10:00');
    expect(shiftTime('09:05:00', -10)).toBe('08:55:00');
  });
  it('null 原样返回，不越过当天边界', () => {
    expect(shiftTime(null, 10)).toBeNull();
    expect(shiftTime('00:05:00', -30)).toBe('00:00:00');
    expect(shiftTime('23:50:00', 30)).toBe('23:59:00');
  });
});
