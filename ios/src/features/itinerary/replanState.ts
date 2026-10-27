// 一键修改后本地列表的合并（Task 3.5）。纯函数，不依赖 RN，方便单测。
// replan 接口只返回新 item + affected_item_ids，其余受影响 item 的新时间要按 id 重新读出来再合并进来。
import type { ItineraryItem } from '@/core/models';

export type ReplanAction = 'replace' | 'remove' | 'shift_time' | 'insert';

export function sortItems(items: ItineraryItem[]): ItineraryItem[] {
  return [...items].sort((a, b) => a.day_index - b.day_index || a.sort_order - b.sort_order);
}

/** 需要重新读取的 id：affected_item_ids + 新 item 本身，去重 */
export function idsToRefetch(affectedIds: string[], newItemId: string | null): string[] {
  return [...new Set([...affectedIds, ...(newItemId ? [newItemId] : [])])];
}

/**
 * 把 replan 的结果合并进当前列表：
 * - fetched 里有的 id：新增或覆盖
 * - affected 里有、但重新读不到的 id：说明已被服务端删除，本地也删掉
 * - remove：目标一定删；replace / shift_time 是原地更新（id 不变），不删目标；
 *   兼容 replace 返回不同 id 的情况：新 item 的 id 不同于目标时，目标也删
 */
export function mergeReplan(params: {
  items: ItineraryItem[];
  targetId: string;
  action: ReplanAction;
  newItemId: string | null;
  affectedIds: string[];
  fetched: ItineraryItem[];
}): ItineraryItem[] {
  const { items, targetId, action, newItemId, affectedIds, fetched } = params;
  const fetchedIds = new Set(fetched.map((i) => i.id));
  const gone = new Set(affectedIds.filter((id) => !fetchedIds.has(id)));
  if (action === 'remove' || (newItemId !== null && newItemId !== targetId)) gone.add(targetId);

  const byId = new Map(items.filter((i) => !gone.has(i.id)).map((i) => [i.id, i]));
  for (const it of fetched) byId.set(it.id, it);
  return sortItems([...byId.values()]);
}
