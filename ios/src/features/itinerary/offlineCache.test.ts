import { describe, expect, it } from 'vitest';
import type { LoadedItinerary } from './api';
import { formatCachedAgo, loadWithCache, readCache, type CacheStore } from './offlineCache';

function memoryStore(): CacheStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: async (k) => data.get(k) ?? null,
    setItem: async (k, v) => {
      data.set(k, v);
    },
  };
}

const trip = {
  title: '成都',
  owner_id: 'user-1',
  market: 'domestic' as const,
  base_hotel_name: null,
  base_lat: null,
  base_lng: null,
  destination_city: '成都',
  start_date: '2026-10-01',
  end_date: '2026-10-03',
  party_size: 2,
  budget_cents: null,
  intercity_transport_cents: null,
  intercity_transport_source: null,
  lodging_budget_cents: null,
  lodging_budget_source: null,
};
const loaded = (items: LoadedItinerary['items'] = []): LoadedItinerary => ({
  trip,
  itinerary: { id: 'i1' } as LoadedItinerary['itinerary'],
  items,
});

describe('loadWithCache', () => {
  it('网络成功：返回新数据并写入缓存', async () => {
    const store = memoryStore();
    const res = await loadWithCache(store, 't1', async () => loaded());
    expect(res.fromCache).toBe(false);
    expect(await readCache(store, 't1')).not.toBeNull();
  });

  it('网络失败且有缓存：回退到缓存', async () => {
    const store = memoryStore();
    await loadWithCache(store, 't1', async () => loaded());
    const res = await loadWithCache(store, 't1', async () => {
      throw new Error('offline');
    });
    expect(res.fromCache).toBe(true);
    expect(res.cachedAt).not.toBeNull();
    expect(res.trip.title).toBe('成都');
  });

  it('网络失败且没缓存：抛出原错误', async () => {
    await expect(
      loadWithCache(memoryStore(), 't1', async () => {
        throw new Error('offline');
      }),
    ).rejects.toThrow('offline');
  });

  it('空行程（还没生成）不覆盖已有缓存', async () => {
    const store = memoryStore();
    await loadWithCache(store, 't1', async () => loaded());
    await loadWithCache(store, 't1', async () => ({ trip, itinerary: null, items: [] }));
    expect((await readCache(store, 't1'))?.itinerary).not.toBeNull();
  });

  it('缓存内容损坏时当作没有缓存', async () => {
    const store = memoryStore();
    store.data.set('itinerary-cache:v1:t1', '{oops');
    expect(await readCache(store, 't1')).toBeNull();
  });

  it('不同 trip 的缓存互不影响', async () => {
    const store = memoryStore();
    await loadWithCache(store, 't1', async () => loaded());
    expect(await readCache(store, 't2')).toBeNull();
  });
});

describe('formatCachedAgo', () => {
  const now = new Date('2026-10-10T12:00:00Z');
  it('各个量级', () => {
    expect(formatCachedAgo('2026-10-10T11:59:40Z', now)).toBe('刚刚');
    expect(formatCachedAgo('2026-10-10T11:30:00Z', now)).toBe('30 分钟前');
    expect(formatCachedAgo('2026-10-10T09:00:00Z', now)).toBe('3 小时前');
    expect(formatCachedAgo('2026-10-05T12:00:00Z', now)).toBe('5 天前');
  });
});
