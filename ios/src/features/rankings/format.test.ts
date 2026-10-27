import { describe, expect, it } from 'vitest';
import { formatReviewCount, poiIdsInItinerary, tripDayCount } from './format';

describe('formatReviewCount', () => {
  it('万、千位、没有', () => {
    expect(formatReviewCount(12345)).toBe('1.2万条评价');
    expect(formatReviewCount(20000)).toBe('2万条评价');
    expect(formatReviewCount(860)).toBe('860 条评价');
    expect(formatReviewCount(null)).toBeNull();
    expect(formatReviewCount(0)).toBeNull();
  });
});

describe('tripDayCount', () => {
  it('含首尾，至少 1 天', () => {
    expect(tripDayCount('2026-10-31', '2026-11-02')).toBe(3);
    expect(tripDayCount('2026-10-31', '2026-10-31')).toBe(1);
  });
});

describe('poiIdsInItinerary', () => {
  it('忽略没有 poi_id 的行', () => {
    const ids = poiIdsInItinerary([{ poi_id: 'a' }, { poi_id: null }, { poi_id: 'b' }]);
    expect([...ids].sort()).toEqual(['a', 'b']);
  });
});
