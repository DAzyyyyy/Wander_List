// 本地假 replan：后端 Task 3.1 没好之前用来调动画和失败回滚。只在 EXPO_PUBLIC_REPLAN_FAKE 打开时用。
//   ok   = 延迟 ~1s 后成功
//   fail = 延迟 ~1s 后失败（测回滚 + toast）
import type { ItineraryItem } from '@/core/models';
import { ApiError } from '@/core/network/apiClient';
import type { ReplanParams, ReplanResult } from './replanApi';
import { shiftTime } from './timeShift';

const POOL = ['宽窄巷子', '武侯祠', '杜甫草堂', '春熙路', '人民公园鹤鸣茶社', '成都博物馆'];
const SHIFT_MIN = 10;

function shifted(items: ItineraryItem[], minutes: number): ItineraryItem[] {
  return items.map((i) => ({ ...i, start_time: shiftTime(i.start_time, minutes), end_time: shiftTime(i.end_time, minutes) }));
}

export async function fakeReplan(params: ReplanParams, current: ItineraryItem[], mode: string): Promise<ReplanResult> {
  await new Promise((r) => setTimeout(r, 1000));
  if (mode === 'fail') throw new ApiError('INTERNAL_ERROR', 500, true);

  const target = current.find((i) => i.id === params.itemId);
  if (!target) throw new ApiError('NOT_FOUND', 404, false);
  const later = current.filter((i) => i.day_index === target.day_index && i.sort_order > target.sort_order);

  if (params.action === 'remove') {
    const fetched = shifted(later, -SHIFT_MIN);
    return { newItemId: null, affectedIds: [target.id, ...fetched.map((i) => i.id)], fetched };
  }

  if (params.action === 'shift_time') {
    const [h, m] = (params.startTime ?? '09:00').split(':').map(Number);
    const [oh, om] = (target.start_time ?? '09:00:00').split(':').map(Number);
    const delta = h * 60 + m - (oh * 60 + om);
    const moved = shifted([target, ...later], delta);
    return { newItemId: null, affectedIds: moved.map((i) => i.id), fetched: moved };
  }

  // replace 和后端一致：原地更新，id 不变
  const candidates = POOL.filter((t) => t !== target.title);
  const updated: ItineraryItem = {
    ...target,
    title: candidates[Math.floor(Math.random() * candidates.length)],
    poi_id: null,
    rating: 4.6,
    notes: '（本地假数据）换了一个同类景点',
    updated_at: new Date().toISOString(),
  };
  const fetched = [updated, ...shifted(later, SHIFT_MIN)];
  return { newItemId: updated.id, affectedIds: fetched.map((i) => i.id), fetched };
}
