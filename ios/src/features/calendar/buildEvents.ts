// 行程 → 日历事件（Task 3.7）。纯函数，不依赖 expo-calendar / RN，方便单测。
import type { ItineraryItem, Market } from '@/core/models';
import { translateText, type AppLanguage } from '../../core/i18n/translate';
import { addDays } from '../trips/dates';

export type CalendarTrip = {
  title: string;
  destination_city: string;
  market: Market;
  start_date: string; // "2026-10-31"
};

export type EventSpec = {
  itemId: string;
  title: string;
  startDate: Date;
  endDate: Date;
  /** 目的地时区；undefined = 按手机时区（海外行程库里没有目的地时区） */
  timeZone?: string;
  location: string;
  notes: string;
  url?: string;
  /** 距开始的分钟数，负数 = 提前 */
  alarms: { relativeOffset: number }[];
};

/** 需购票 / 需预定的景点，提前 2 天提醒（分钟） */
export const BOOKING_ALARM_MIN = -2 * 24 * 60;
const DEFAULT_DURATION_MIN = 60;

/** 行程里用餐行的标题自己就带「午餐 · 店名」，这种不再加前缀，免得变成「用餐 · 午餐 · 店名」 */
const MEAL_WORD = /^(早餐|早午餐|午餐|晚餐|夜宵|下午茶)/;

export type MapPlatform = 'ios' | 'other';

/**
 * 点了能导航的链接。createEvent 没有结构化地点（官方文档里只有闹钟有），日历里的 location 只是文字，点不开，
 * 所以另放一个链接。用「名称 + 城市」搜索而不是坐标：Apple 地图在国内外用的坐标系不同，坐标会偏。
 */
export function navigationUrl(name: string, city: string, platform: MapPlatform): string {
  const q = encodeURIComponent(`${name} ${city}`);
  return platform === 'ios' ? `https://maps.apple.com/?q=${q}` : `geo:0,0?q=${q}`;
}

/** 国内行程固定 UTC+8（中国不实行夏令时）；海外没有目的地时区信息，返回 null */
export function destinationOffset(market: Market): { timeZone: string; offset: string } | null {
  return market === 'domestic' ? { timeZone: 'Asia/Shanghai', offset: '+08:00' } : null;
}

/** "2026-10-31" + "09:00:00" → 目的地当地时间对应的那一刻；没有偏移就按手机本地时间 */
export function toInstant(date: string, time: string, offset?: string): Date {
  const hhmmss = time.length === 5 ? `${time}:00` : time.slice(0, 8);
  return new Date(`${date}T${hhmmss}${offset ?? ''}`);
}

export function calendarTitle(tripTitle: string): string {
  return `Wander List · ${tripTitle}`;
}

function buildNotes(item: ItineraryItem, navUrl: string, language: AppLanguage): string {
  const lines: string[] = [];
  if (item.notes) lines.push(item.notes);
  const flags: string[] = [];
  if (item.needs_ticket) flags.push(translateText('🎫 需提前购票', language));
  if (item.needs_reservation) flags.push(translateText('📅 需提前预定', language));
  if (flags.length) lines.push(`${flags.join('  ')}${language === 'en' ? ' (2-day reminder set)' : '（已设置提前 2 天提醒）'}`);
  if (item.booking_url) lines.push(`${language === 'en' ? 'Booking' : '预订链接'}：${item.booking_url}`);
  lines.push(`${language === 'en' ? 'Navigate' : '导航'}：${navUrl}`);
  return lines.join('\n');
}

/** 景点和用餐各出一个事件；交通 / 住宿 / 自由活动不出；没有开始时间的跳过 */
export function buildCalendarEvents(
  trip: CalendarTrip,
  items: ItineraryItem[],
  platform: MapPlatform = 'ios',
  language: AppLanguage = 'zh',
): EventSpec[] {
  const tz = destinationOffset(trip.market);
  return [...items]
    .filter((i) => (i.kind === 'poi' || i.kind === 'meal') && i.start_time)
    .sort((a, b) => a.day_index - b.day_index || a.sort_order - b.sort_order)
    .map((item) => {
      const date = addDays(trip.start_date, item.day_index - 1);
      const startDate = toInstant(date, item.start_time as string, tz?.offset);
      const endDate = item.end_time
        ? toInstant(date, item.end_time, tz?.offset)
        : new Date(startDate.getTime() + (item.duration_min ?? DEFAULT_DURATION_MIN) * 60_000);
      const needsBooking = item.needs_ticket || item.needs_reservation;
      const navUrl = navigationUrl(item.title, trip.destination_city, platform);
      return {
        itemId: item.id,
        title: translateText(
          item.kind === 'meal' && !MEAL_WORD.test(item.title) ? `用餐 · ${item.title}` : item.title,
          language,
        ),
        startDate,
        endDate: endDate > startDate ? endDate : new Date(startDate.getTime() + DEFAULT_DURATION_MIN * 60_000),
        timeZone: tz?.timeZone,
        // 加上城市名，系统日历里点地点时才能搜到对的那一家
        location: language === 'en'
          ? `${translateText(item.title, language)}, ${translateText(trip.destination_city, language)}`
          : `${item.title}，${trip.destination_city}`,
        notes: buildNotes(item, navUrl, language),
        // 有预订链接用预订链接，没有就填导航链接，日历里点 URL 栏就能跳地图
        url: item.booking_url ?? navUrl,
        alarms: needsBooking ? [{ relativeOffset: BOOKING_ALARM_MIN }] : [],
      };
    });
}
