// 触发行程生成：走 C 的 Agent 服务 POST /api/itinerary/generate，见 docs/design/backend/api.md。
// 202 立刻返回 run_id，生成在后台跑；生成中页面（Task 2.13）拿 run_id 轮询 / 订阅进度。
import { config } from '@/core/config';
import { api } from '@/core/network/apiClient';

export type GenerationRun = { run_id: string; status: 'running' };

export async function startGeneration(
  tripId: string,
  regenerate = false,
  note?: string,
): Promise<GenerationRun> {
  return api.post<GenerationRun>(
    '/api/itinerary/generate',
    { trip_id: tripId, regenerate, ...(note ? { note } : {}) },
    { baseUrl: config.agentBaseUrl },
  );
}
