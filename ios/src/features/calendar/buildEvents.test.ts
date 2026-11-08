import { describe, expect, it } from 'vitest';
import type { ItineraryItem } from '@/core/models';
import { BOOKING_ALARM_MIN, buildCalendarEvents, calendarTitle, navigationUrl, toInstant } from './buildEvents';

function item(extra: Partial<ItineraryItem>): ItineraryItem {
  return {
    id: 'i',
    day_index: 1,
    sort_order: 0,
    kind: 'poi',
    title: '宽窄巷子',
    start_time: '09:00:00',
    end_time: '11:00:00',
    duration_min: 120,
    needs_ticket: false,
    needs_reservation: false,
    notes: null,
    booking_url: null,
    ...extra,
  } as ItineraryItem;
}

const domestic = { title: '成都 3 天', destination_city: '成都', market: 'domestic' as const, start_date: '2026-10-31' };
const overseas = { title: '东京 3 天', destination_city: '东京', market: 'overseas' as const, start_date: '2026-10-31' };

describe('toInstant', () => {
  it('带偏移时是目的地当地时间对应的那一刻，和手机时区无关', () => {
    expect(toInstant('2026-10-31', '09:00:00', '+08:00').toISOString()).toBe('2026-10-31T01:00:00.000Z');
  });
  it('兼容 HH:MM', () => {
    expect(toInstant('2026-10-31', '09:00', '+08:00').toISOString()).toBe('2026-10-31T01:00:00.000Z');
  });
});

describe('buildCalendarEvents', () => {
  it('国内行程：设 Asia/Shanghai，第 N 天对应日期正确', () => {
    const [e] = buildCalendarEvents(domestic, [item({ day_index: 2 })]);
    expect(e.timeZone).toBe('Asia/Shanghai');
    expect(e.startDate.toISOString()).toBe('2026-11-01T01:00:00.000Z');
    expect(e.endDate.toISOString()).toBe('2026-11-01T03:00:00.000Z');
  });

  it('海外行程：没有目的地时区，不设 timeZone', () => {
    const [e] = buildCalendarEvents(overseas, [item({})]);
    expect(e.timeZone).toBeUndefined();
  });

  it('只出景点和用餐，交通 / 住宿 / 没有开始时间的跳过', () => {
    const events = buildCalendarEvents(domestic, [
      item({ id: 'a' }),
      item({ id: 'm', kind: 'meal', title: '陈麻婆豆腐', sort_order: 1 }),
      item({ id: 't', kind: 'transit', sort_order: 2 }),
      item({ id: 'l', kind: 'lodging', sort_order: 3 }),
      item({ id: 'n', start_time: null, sort_order: 4 }),
    ]);
    expect(events.map((e) => e.itemId)).toEqual(['a', 'm']);
    expect(events[1].title).toBe('用餐 · 陈麻婆豆腐');
  });

  it('用餐标题已经带「午餐 · 」「晚餐 · 」时不再加前缀', () => {
    const events = buildCalendarEvents(domestic, [
      item({ id: 'a', kind: 'meal', title: '午餐 · 上井日料' }),
      item({ id: 'b', kind: 'meal', title: '晚餐 · 叶婆婆', sort_order: 1 }),
      item({ id: 'c', kind: 'meal', title: '陈麻婆豆腐', sort_order: 2 }),
    ]);
    expect(events.map((e) => e.title)).toEqual(['午餐 · 上井日料', '晚餐 · 叶婆婆', '用餐 · 陈麻婆豆腐']);
  });

  it('按天、按 sort_order 排序', () => {
    const events = buildCalendarEvents(domestic, [
      item({ id: 'd2', day_index: 2 }),
      item({ id: 'b', sort_order: 1 }),
      item({ id: 'a', sort_order: 0 }),
    ]);
    expect(events.map((e) => e.itemId)).toEqual(['a', 'b', 'd2']);
  });

  it('需购票 / 需预定：备注里写明，并提前 2 天提醒；有预订链接也带上', () => {
    const [e] = buildCalendarEvents(domestic, [
      item({ needs_ticket: true, needs_reservation: true, notes: '早点去人少', booking_url: 'https://example.com/book' }),
    ]);
    expect(e.alarms).toEqual([{ relativeOffset: BOOKING_ALARM_MIN }]);
    expect(BOOKING_ALARM_MIN).toBe(-2880);
    expect(e.notes).toContain('早点去人少');
    expect(e.notes).toContain('🎫 需提前购票');
    expect(e.notes).toContain('📅 需提前预定');
    expect(e.notes).toContain('https://example.com/book');
    expect(e.url).toBe('https://example.com/book');
  });

  it('不需要预订的没有提醒', () => {
    expect(buildCalendarEvents(domestic, [item({})])[0].alarms).toEqual([]);
  });

  it('没有结束时间时按建议时长；结束早于开始时兜底 1 小时', () => {
    const [a] = buildCalendarEvents(domestic, [item({ end_time: null, duration_min: 90 })]);
    expect(a.endDate.getTime() - a.startDate.getTime()).toBe(90 * 60_000);
    const [b] = buildCalendarEvents(domestic, [item({ end_time: '08:00:00' })]);
    expect(b.endDate.getTime() - b.startDate.getTime()).toBe(60 * 60_000);
  });

  it('地点带城市名', () => {
    expect(buildCalendarEvents(domestic, [item({})])[0].location).toBe('宽窄巷子，成都');
  });
});

describe('导航链接', () => {
  it('iOS 用 Apple 地图按名称 + 城市搜索，不带坐标', () => {
    const url = navigationUrl('宽窄巷子', '成都', 'ios');
    expect(url).toBe(`https://maps.apple.com/?q=${encodeURIComponent('宽窄巷子 成都')}`);
    expect(url).not.toMatch(/ll=/);
  });
  it('其他平台用 geo: 交给系统里的地图 App', () => {
    expect(navigationUrl('东京塔', '东京', 'other')).toBe(`geo:0,0?q=${encodeURIComponent('东京塔 东京')}`);
  });
  it('备注里有导航链接；没有预订链接时 URL 栏填导航链接', () => {
    const [e] = buildCalendarEvents(domestic, [item({})]);
    expect(e.notes).toContain('导航：https://maps.apple.com/?q=');
    expect(e.url).toContain('maps.apple.com');
  });
  it('有预订链接时 URL 栏仍是预订链接，导航链接只放备注', () => {
    const [e] = buildCalendarEvents(domestic, [item({ booking_url: 'https://example.com/book' })]);
    expect(e.url).toBe('https://example.com/book');
    expect(e.notes).toContain('maps.apple.com');
  });
});

describe('calendarTitle', () => {
  it('带前缀，方便用户在日历列表里认出来', () => {
    expect(calendarTitle('成都 3 天')).toBe('Wander List · 成都 3 天');
  });
});
