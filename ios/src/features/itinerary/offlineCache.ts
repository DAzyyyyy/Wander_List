// 离线缓存（Task 3.9）：每次成功读到行程就整份存一份，网络失败时回退到这份。
// 逻辑和存储分开，方便不依赖 expo-sqlite 做单元测试。
import type { LoadedItinerary } from './api';

export type CacheStore = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

export type CachedItinerary = LoadedItinerary & { cachedAt: string };

export type LoadResult = LoadedItinerary & {
  /** true = 这是上次缓存的内容（当前没连上服务器） */
  fromCache: boolean;
  cachedAt: string | null;
};

const VERSION = 1;

function key(tripId: string): string {
  return `itinerary-cache:v${VERSION}:${tripId}`;
}

export async function readCache(store: CacheStore, tripId: string): Promise<CachedItinerary | null> {
  try {
    const raw = await store.getItem(key(tripId));
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (!value || !Array.isArray(value.items) || !value.trip || typeof value.cachedAt !== 'string') return null;
    return value as CachedItinerary;
  } catch {
    return null;
  }
}

export async function writeCache(store: CacheStore, tripId: string, data: LoadedItinerary, now = new Date()): Promise<void> {
  // 没生成过行程的空结果不缓存，免得覆盖掉之前存的有效行程
  if (!data.itinerary) return;
  try {
    await store.setItem(key(tripId), JSON.stringify({ ...data, cachedAt: now.toISOString() }));
  } catch (e) {
    console.warn('writeCache failed', e);
  }
}

/** 先请求网络；成功就更新缓存，失败且有缓存就回退到缓存，没缓存才把错误抛出去。 */
export async function loadWithCache(
  store: CacheStore,
  tripId: string,
  fetcher: () => Promise<LoadedItinerary>,
): Promise<LoadResult> {
  try {
    const data = await fetcher();
    await writeCache(store, tripId, data);
    return { ...data, fromCache: false, cachedAt: null };
  } catch (e) {
    const cached = await readCache(store, tripId);
    if (!cached) throw e;
    return { ...cached, fromCache: true };
  }
}

/** "3 分钟前" / "2 小时前" / "5 天前" */
export function formatCachedAgo(cachedAt: string, now = new Date()): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(cachedAt).getTime()) / 60000));
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  return `${Math.floor(hours / 24)} 天前`;
}
