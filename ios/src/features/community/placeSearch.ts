import { config } from '../../core/config';
import type { Market, RankedPoi } from '../../core/models';
import { api } from '../../core/network/apiClient';

export async function searchCommunityPlace(city: string, keyword: string, market: Market): Promise<RankedPoi[]> {
  const result = await api.get<{ items: RankedPoi[] }>('/api/community/place-search', {
    baseUrl: config.agentBaseUrl,
    query: { city, keyword, market },
  });
  return result.items;
}
