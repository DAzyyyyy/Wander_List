// 一键修改（Task 3.5）。真接口见 openapi.yaml 的 /api/itinerary/replan；
// EXPO_PUBLIC_REPLAN_FAKE 打开时走本地假实现，后端没好之前用来调动画。
import { config } from '@/core/config';
import type { ItineraryItem } from '@/core/models';
import { api } from '@/core/network/apiClient';
import { supabase } from '@/core/supabase/client';
import { fakeReplan } from './replanFake';
import { idsToRefetch, type ReplanAction } from './replanState';

export type ReplanParams = {
  itineraryId: string;
  itemId: string;
  action: ReplanAction;
  reason?: string;
  /** 仅 shift_time：目标开始时间 "HH:MM" */
  startTime?: string;
};

export type ReplanResult = {
  newItemId: string | null;
  affectedIds: string[];
  /** 已经按 id 读出来的最新 item（新 item + 被顺延的 item） */
  fetched: ItineraryItem[];
};

type ReplanResponse = { item?: { id: string } | null; affected_item_ids?: string[] };

export async function replanItem(params: ReplanParams, current: ItineraryItem[]): Promise<ReplanResult> {
  if (config.replanFake) return fakeReplan(params, current, config.replanFake);

  const res = await api.post<ReplanResponse>(
    '/api/itinerary/replan',
    { itinerary_id: params.itineraryId, item_id: params.itemId, action: params.action, reason: params.reason, start_time: params.startTime },
    { baseUrl: config.agentBaseUrl },
  );
  const affectedIds = res.affected_item_ids ?? [];
  const newItemId = res.item?.id ?? null;

  // 只刷新受影响的 item，不整页重拉
  const ids = idsToRefetch(affectedIds, newItemId);
  let fetched: ItineraryItem[] = [];
  if (ids.length > 0) {
    const { data, error } = await supabase.from('itinerary_items').select('*').in('id', ids);
    if (error) throw error;
    fetched = data as ItineraryItem[];
  }
  return { newItemId, affectedIds, fetched };
}
