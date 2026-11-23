// 行程页 AI 对话（POST /api/itinerary/chat，C 的 Agent 服务）：一句话改行程。
// 服务端理解成 clear_day / remove / replace / shift_time / move / shift_all 等操作再执行，返回一句回复；不存对话记录。
import { config } from '@/core/config';
import { api } from '@/core/network/apiClient';
import { currentLanguage } from '@/core/i18n/runtime';
import type { ChatTurn } from './chatState';

export type ChatActionResult = {
  op:
    | 'clear_day'
    | 'remove'
    | 'replace'
    | 'shift_time'
    | 'start_after'
    | 'leave_by'
    | 'add'
    | 'shift_all'
    | 'move'
    | 'swap'
    | 'replace_with'
    | 'add_named';
  /** 时间不够被去掉的景点；add / add_named：加上的景点或餐厅 */
  dropped?: string[];
  added?: string[];
  /** move / swap：挪到了哪一天 */
  moved?: { title: string; day: number }[];
  ok: boolean;
  item_id?: string | null;
  day?: number | null;
  title?: string | null;
  new_title?: string | null;
  message?: string | null;
};

export type ChatResponse = {
  reply: string;
  actions: ChatActionResult[];
  affected_item_ids: string[];
};

export function sendChat(params: {
  itineraryId: string;
  message: string;
  dayIndex: number;
  history: ChatTurn[];
}): Promise<ChatResponse> {
  return api.post<ChatResponse>(
    '/api/itinerary/chat',
    {
      itinerary_id: params.itineraryId,
      message: params.message,
      day_index: params.dayIndex,
      history: params.history,
      language: currentLanguage(),
    },
    { baseUrl: config.agentBaseUrl },
  );
}
