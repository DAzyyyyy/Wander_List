import { describe, expect, it } from 'vitest';
import type { ItineraryItem } from '@/core/models';
import {
  dayDateLabel,
  distanceMeters,
  formatDistance,
  formatDuration,
  formatTicketPrice,
  formatTimeRange,
  groupByDay,
  nextStopHint,
  withEmptyDays,
} from './format';

function item(partial: Partial<ItineraryItem>): ItineraryItem {
  return {
    id: 'id',
    itinerary_id: 'itin',
    day_index: 1,
    sort_order: 0,
    kind: 'poi',
    title: '景点',
    poi_id: null,
    lat: null,
    lng: null,
    start_time: null,
    end_time: null,
    duration_min: null,
    needs_reservation: false,
    needs_ticket: false,
    opening_hours: null,
    ticket_price_cents: null,
    est_cost_cents: null,
    rating: null,
    booking_url: null,
    notes: null,
    locked: false,
    created_at: '',
    updated_at: '',
    ...partial,
  };
}

describe('groupByDay', () => {
  it('按天分组并排序，乱序输入也对', () => {
    const days = groupByDay([
      item({ title: 'B', day_index: 2, sort_order: 0 }),
      item({ title: 'A2', day_index: 1, sort_order: 1 }),
      item({ title: 'A1', day_index: 1, sort_order: 0 }),
    ]);
    expect(days.map((d) => d.dayIndex)).toEqual([1, 2]);
    expect(days[0].items.map((i) => i.title)).toEqual(['A1', 'A2']);
  });

  it('空行程', () => {
    expect(groupByDay([])).toEqual([]);
  });
});

describe('时间和时长', () => {
  it('时间段去掉秒', () => {
    expect(formatTimeRange('09:00:00', '11:30:00')).toBe('09:00–11:30');
    expect(formatTimeRange('09:00:00', null)).toBe('09:00 开始');
    expect(formatTimeRange(null, null)).toBeNull();
  });

  it('时长取整到半小时', () => {
    expect(formatDuration(45)).toBe('45 分钟');
    expect(formatDuration(60)).toBe('1 小时');
    expect(formatDuration(90)).toBe('1.5 小时');
    expect(formatDuration(100)).toBe('1.5 小时');
    expect(formatDuration(120)).toBe('2 小时');
    expect(formatDuration(null)).toBeNull();
    expect(formatDuration(0)).toBeNull();
  });

  it('第 N 天的日期，跨月', () => {
    expect(dayDateLabel('2026-10-01', 1)).toBe('10月1日');
    expect(dayDateLabel('2026-09-30', 2)).toBe('10月1日');
  });
});

describe('距离', () => {
  // 成都：天府广场 → 宽窄巷子，直线大约 2 公里
  const tianfu = { lat: 30.6574, lng: 104.0658 };
  const kuanzhai = { lat: 30.6636, lng: 104.0531 };

  it('haversine 量级正确', () => {
    const m = distanceMeters(tianfu, kuanzhai);
    expect(m).toBeGreaterThan(1000);
    expect(m).toBeLessThan(2000);
    expect(distanceMeters(tianfu, tianfu)).toBe(0);
  });

  it('展示：米 / 公里', () => {
    expect(formatDistance(854)).toBe('850 米');
    expect(formatDistance(1234)).toBe('1.2 公里');
    expect(formatDistance(12_345)).toBe('12 公里');
  });
});

describe('nextStopHint', () => {
  const items = [
    item({ title: '天府广场', lat: 30.6574, lng: 104.0658 }),
    item({ title: '午餐', kind: 'meal' }),
    item({ title: '宽窄巷子', lat: 30.6636, lng: 104.0531 }),
  ];

  it('跳过没坐标的用餐，指向后面第一个有坐标的', () => {
    const hint = nextStopHint(items, 0);
    expect(hint?.title).toBe('宽窄巷子');
    expect(hint?.distance).toMatch(/公里$/);
  });

  it('自己没坐标 / 已是最后一站 → null', () => {
    expect(nextStopHint(items, 1)).toBeNull();
    expect(nextStopHint(items, 2)).toBeNull();
  });
});

describe('formatTicketPrice', () => {
  it('整数元、带小数、免费、未知', () => {
    expect(formatTicketPrice(6000)).toBe('¥60');
    expect(formatTicketPrice(5950)).toBe('¥59.5');
    expect(formatTicketPrice(5999)).toBe('¥59.99');
    expect(formatTicketPrice(0)).toBe('免费');
    expect(formatTicketPrice(null)).toBeNull();
  });
});

describe('withEmptyDays', () => {
  it('keeps a cleared day as an empty tab', () => {
    const days = withEmptyDays(groupByDay([item({ day_index: 1 }), item({ day_index: 3 })]), '2026-10-06', '2026-10-08');
    expect(days.map((d) => [d.dayIndex, d.items.length])).toEqual([
      [1, 1],
      [2, 0],
      [3, 1],
    ]);
  });
  it('leaves a fully empty itinerary empty', () => {
    expect(withEmptyDays([], '2026-10-06', '2026-10-08')).toEqual([]);
  });
});
