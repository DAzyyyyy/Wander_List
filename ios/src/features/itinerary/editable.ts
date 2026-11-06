// 哪些卡片能一键修改、能做哪些操作、失败时怎么提示（Task 3.5，对接 C 的 #77 用餐行支持）。纯函数，方便单测。
import type { ItineraryItem } from '@/core/models';
import type { ReplanAction } from './replanState';

/** 景点（要有 poi_id）和用餐能改；交通 / 住宿 / 自由活动后端会返回 422，所以不显示 ⋯ */
export function canEditCard(item: Pick<ItineraryItem, 'kind' | 'poi_id'>): boolean {
  return item.kind === 'meal' || (item.kind === 'poi' && !!item.poi_id);
}

/** 用餐时间由排期决定，后端对 shift_time 返回 422，所以用餐只有「换一家 / 删掉」 */
export function menuActions(kind: ItineraryItem['kind']): ('replace' | 'shift_time' | 'remove')[] {
  return kind === 'meal' ? ['replace', 'remove'] : ['replace', 'shift_time', 'remove'];
}

export const ACTION_LABEL: Record<'replace' | 'shift_time' | 'remove', (kind: ItineraryItem['kind']) => string> = {
  replace: (kind) => (kind === 'meal' ? '换一家' : '换一个'),
  shift_time: () => '调整时间',
  remove: () => '删掉',
};

/** 通用错误文案里有几句对特定操作不合适，这里单独覆盖；返回 null = 用通用文案 */
export function replanErrorOverride(action: ReplanAction, kind: ItineraryItem['kind'] | 'restaurant', code: string): string | null {
  if (action === 'shift_time' && code === 'DAY_FULL') return '这个时间排不进去，换个时间试试';
  if (action === 'replace' && code === 'NO_ALTERNATIVE') {
    return kind === 'meal' ? '附近没有合适的餐厅了，先保留这家吧' : null;
  }
  // 餐厅榜 insert：不营业或排不下这顿饭
  if (action === 'insert' && kind === 'restaurant' && code === 'DAY_FULL') {
    return '这家店在这个饭点不营业，或这一天排不下了，换一天或换一顿试试';
  }
  return null;
}
