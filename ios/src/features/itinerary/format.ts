// 行程卡片用的纯函数：分天、时间 / 时长 / 距离的展示。
import type { ItineraryItem } from '@/core/models';
import { addDays, parseISODate } from '../trips/dates';

export type ItineraryDay = { dayIndex: number; items: ItineraryItem[] };

/** 按 day_index 分组，天和天内都排好序。没有 item 的天不出现 */
export function groupByDay(items: ItineraryItem[]): ItineraryDay[] {
  const byDay = new Map<number, ItineraryItem[]>();
  for (const item of items) {
    const list = byDay.get(item.day_index) ?? [];
    list.push(item);
    byDay.set(item.day_index, list);
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => a - b)
    .map(([dayIndex, list]) => ({ dayIndex, items: [...list].sort((a, b) => a.sort_order - b.sort_order) }));
}

/** 行程有内容时，把整天被清空（AI 对话「今天不想玩了」）的日子补回来，Day tab 不会消失 */
export function withEmptyDays(days: ItineraryDay[], startDate: string, endDate: string): ItineraryDay[] {
  if (days.length === 0) return days; // 整个行程都空：交给页面的空状态
  const total = Math.round((parseISODate(endDate).getTime() - parseISODate(startDate).getTime()) / 86_400_000) + 1;
  if (!Number.isFinite(total) || total <= 0) return days;
  const byIndex = new Map(days.map((d) => [d.dayIndex, d]));
  const last = Math.max(total, ...days.map((d) => d.dayIndex));
  return Array.from({ length: last }, (_, i) => byIndex.get(i + 1) ?? { dayIndex: i + 1, items: [] });
}

/** "09:00:00" → "09:00" */
export function formatTime(time: string | null): string | null {
  return time ? time.slice(0, 5) : null;
}

/** "09:00–11:30"；只有开始时间时 "09:00 开始"；都没有返回 null */
export function formatTimeRange(start: string | null, end: string | null): string | null {
  const s = formatTime(start);
  const e = formatTime(end);
  if (s && e) return `${s}–${e}`;
  if (s) return `${s} 开始`;
  return null;
}

/** 90 → "1.5 小时"，45 → "45 分钟"，120 → "2 小时" */
export function formatDuration(minutes: number | null): string | null {
  if (minutes === null || minutes <= 0) return null;
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.round((minutes / 60) * 2) / 2; // 取整到半小时
  return `${hours} 小时`;
}

/** Day tab 的副标题：行程第 dayIndex 天的日期，"10月2日" */
export function dayDateLabel(tripStartDate: string, dayIndex: number): string {
  const d = parseISODate(addDays(tripStartDate, dayIndex - 1));
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

/** 两点间直线距离（米），haversine */
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000;
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** 850 → "850 米"，1234 → "1.2 公里"，12345 → "12 公里" */
export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters / 10) * 10} 米`;
  const km = meters / 1000;
  return km < 10 ? `${km.toFixed(1)} 公里` : `${Math.round(km)} 公里`;
}

/**
 * 到下一站的提示。Agent 还没写通勤数据（transit item），先用坐标算直线距离；
 * 用餐等没有坐标的 item 跳过，找后面第一个有坐标的。任一端没坐标返回 null。
 */
export function nextStopHint(items: ItineraryItem[], index: number): { title: string; distance: string } | null {
  const current = items[index];
  if (!current || current.lat === null || current.lng === null) return null;
  const next = items.slice(index + 1).find((it) => it.lat !== null && it.lng !== null);
  if (!next) return null;
  const meters = distanceMeters({ lat: current.lat, lng: current.lng }, { lat: next.lat!, lng: next.lng! });
  return { title: next.title, distance: formatDistance(meters) };
}

/** 整数分 → "¥60" / "¥59.5"；0 → "免费" */
export function formatTicketPrice(cents: number | null): string | null {
  if (cents === null) return null;
  if (cents === 0) return '免费';
  const yuan = cents / 100;
  return `¥${Number.isInteger(yuan) ? yuan : yuan.toFixed(2).replace(/0$/, '')}`;
}
