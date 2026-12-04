import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.hoisted(() => vi.fn());
vi.mock('../../core/network/apiClient', () => ({ api: { get } }));
vi.mock('../../core/config', () => ({ config: { agentBaseUrl: 'https://agent.example' } }));
import { searchCommunityPlace } from './placeSearch';
import { poiPhotoSource } from '../itinerary/photo';

describe('community photo market', () => {
  beforeEach(() => { get.mockReset(); get.mockResolvedValue({ items: [] }); });
  it.each(['domestic', 'overseas'] as const)('sends %s to the search service', async (market) => {
    await searchCommunityPlace('东京', '东京塔', market);
    expect(get).toHaveBeenCalledWith('/api/community/place-search', {
      baseUrl: 'https://agent.example', query: { city: '东京', keyword: '东京塔', market },
    });
  });
  it('uses the Google photo proxy for overseas and Amap for domestic trips', () => {
    const poi = { kind: 'poi' as const, poi_id: 'place-id' };
    expect(poiPhotoSource(poi, 'overseas', 'token', 'https://api.example')?.uri).toContain('/photos/google/');
    expect(poiPhotoSource(poi, 'domestic', 'token', 'https://api.example')?.uri).toContain('/photos/amap/');
  });
});
