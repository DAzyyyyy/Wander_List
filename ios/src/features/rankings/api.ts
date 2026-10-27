// 榜单（Task 3.8）：GET /api/rankings 部署在 Agent 服务里（用 agentBaseUrl），见 openapi.yaml。
import { config } from '@/core/config';
import type { Market, RankedPoi } from '@/core/models';
import { api } from '@/core/network/apiClient';

export type RankingType = 'attraction' | 'restaurant';

export async function fetchRankings(params: { city: string; type: RankingType; market: Market; limit?: number }): Promise<RankedPoi[]> {
  const res = await api.get<{ items: RankedPoi[] }>('/api/rankings', {
    query: { city: params.city, type: params.type, market: params.market, limit: params.limit ?? 20 },
    baseUrl: config.agentBaseUrl,
  });
  return res.items;
}
