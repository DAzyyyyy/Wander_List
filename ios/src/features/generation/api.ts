// 生成任务状态：C 的 Agent 服务 GET /api/agent/runs/{runId}（openapi.yaml getAgentRunStatus）。
// agent_runs 表对客户端不可见（只有 service role 能读），所以没法订阅 Realtime，只能轮询。
import { config } from '@/core/config';
import { api } from '@/core/network/apiClient';

export type RunStatus = {
  run_id: string;
  status: 'running' | 'succeeded' | 'failed';
  itinerary_id: string | null;
  // 下面三个契约里还没有，已在 PR #37 里请 C 补；有了自动生效
  current_node?: string | null;
  error_code?: string | null;
  min_budget_cents?: number | null;
};

export async function getRunStatus(runId: string, signal?: AbortSignal): Promise<RunStatus> {
  return api.get<RunStatus>(`/api/agent/runs/${encodeURIComponent(runId)}`, {
    baseUrl: config.agentBaseUrl,
    signal,
  });
}
