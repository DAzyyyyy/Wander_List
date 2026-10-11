// 卡片封面（Task 3.4）：走后端 GET /api/photos/{provider}/{poiId}（302 到真实图片，key 不外泄）。
// itinerary_items 没有 provider 列，按 trip.market 推：domestic → 高德，overseas → Google。
import type { ItineraryItem, Market } from '@/core/models';

export type PhotoSource = { uri: string; headers: Record<string, string> };

const PROVIDER_BY_MARKET: Record<Market, 'amap' | 'google'> = { domestic: 'amap', overseas: 'google' };

export function poiPhotoSource(
  item: Pick<ItineraryItem, 'kind' | 'poi_id'>,
  market: Market | undefined,
  token: string | undefined,
  apiBaseUrl: string,
  widthPx = 720,
): PhotoSource | null {
  if (!market || !token || !item.poi_id) return null;
  if (item.kind !== 'poi' && item.kind !== 'meal') return null; // 交通 / 住宿 / 自由活动没有 POI 图
  const provider = PROVIDER_BY_MARKET[market];
  const uri = `${apiBaseUrl}/api/photos/${provider}/${encodeURIComponent(item.poi_id)}?w=${widthPx}`;
  return { uri, headers: { Authorization: `Bearer ${token}` } };
}
