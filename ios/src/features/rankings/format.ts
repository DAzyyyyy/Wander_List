// 榜单页用的纯函数。
import { daysBetween } from '../trips/dates';

/** 12345 → "1.2万条评价"；860 → "860 条评价"；没有 / 0 → null（高德不给评论数） */
export function formatReviewCount(count: number | null): string | null {
  if (!count || count <= 0) return null;
  if (count >= 10000) return `${(count / 10000).toFixed(1).replace(/\.0$/, '')}万条评价`;
  return `${count} 条评价`;
}

/** 行程一共几天（含首尾） */
export function tripDayCount(startDate: string, endDate: string): number {
  return Math.max(1, daysBetween(startDate, endDate) + 1);
}

/** 行程里已经有的 poi_id，用来把榜单里重复的标成「已在行程」 */
export function poiIdsInItinerary(items: { poi_id: string | null }[]): Set<string> {
  return new Set(items.map((i) => i.poi_id).filter((id): id is string => !!id));
}
