import { PoiImage } from '@/features/itinerary/PoiImage';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '@/core/i18n/native';
import { colors } from '@/core/design-system';
import { config } from '@/core/config';
import { searchCommunityPlace } from './placeSearch';
import { createLimiter, normalizeName, placeKeyword, rankCandidates } from './placeMatch';
import type { Market, RankedPoi } from '@/core/models';
import { supabase } from '@/core/supabase/client';
import { poiPhotoSource, type PhotoSource } from '@/features/itinerary/photo';
import { fetchRankings } from '@/features/rankings/api';

const requests = new Map<string, Promise<RankedPoi[]>>();
function rankings(city: string, market: Market) {
  const key = `${market}:${city}`;
  let pending = requests.get(key);
  if (!pending) {
    pending = fetchRankings({ city, market, type: 'attraction', limit: 25 }).catch(() => { requests.delete(key); return []; });
    requests.set(key, pending);
  }
  return pending;
}

// 同一屏十几个站点同时搜会打满高德 QPS（日志里是 504），最多 2 个并发、失败重试一次。
const limit = createLimiter(2);
const searches = new Map<string, Promise<RankedPoi[]>>();
function search(city: string, keyword: string, market: Market) {
  const key = `${market}:${city}:${keyword}`;
  let pending = searches.get(key);
  if (!pending) {
    pending = limit(() => searchCommunityPlace(city, keyword, market)).catch(() => { searches.delete(key); return []; });
    searches.set(key, pending);
  }
  return pending;
}

const aliases: Record<string, string[]> = { '断桥': ['断桥残雪'], '曲院风荷': ['曲院风荷景区'], '湖滨夜景': ['湖滨步行街'], '建设路': ['建设路小吃街'], '熊猫基地': ['成都大熊猫繁育研究基地'] };

/** 站点名对上榜单或地图搜索结果才显示照片；某张图加载失败就换下一个候选。 */
export function PlacePhoto({ city, name, nameEn, language, market }: { city: string; name: string; nameEn: string; market: Market; language: 'zh' | 'en' }) {
  const keyword = placeKeyword(name);
  const keywordEn = placeKeyword(nameEn);
  const [candidates, setCandidates] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const [token, setToken] = useState<string | undefined>();
  useEffect(() => {
    let active = true;
    setCandidates([]);
    setIndex(0);
    if (!keyword) return () => { active = false; };
    void (async () => {
      const wanted = [keyword, keywordEn ?? '', ...(aliases[keyword] ?? [])].map(normalizeName).filter(Boolean);
      const [places, { data }] = await Promise.all([rankings(city, market), supabase.auth.getSession()]);
      if (!active) return;
      setToken(data.session?.access_token);
      const fromRankings = rankCandidates(places, wanted);
      if (fromRankings.length) { setCandidates(fromRankings); return; }
      const results = await search(city, aliases[keyword]?.[0] ?? keyword, market);
      if (active) setCandidates(rankCandidates(results, wanted));
    })().catch(() => { if (active) setCandidates([]); });
    return () => { active = false; };
  }, [city, keyword, keywordEn, market]);

  // 只有「晚餐」这种没选餐厅的用餐行：没有地点可配图，整个照片框都不显示
  if (!keyword) return null;
  const poiId = candidates[index];
  const source: PhotoSource | null = poiId ? poiPhotoSource({ kind: 'poi', poi_id: poiId }, market, token, config.apiBaseUrl, 720) : null;
  return source
    ? <PoiImage key={poiId} source={source} style={styles.image} resizeMode="cover" onError={() => setIndex((i) => i + 1)} accessibilityLabel={language === 'zh' ? keyword : keywordEn ?? keyword} />
    : <View style={styles.placeholder}><Text style={styles.emoji}>📍</Text><Text style={styles.placeholderText}>{language === 'zh' ? '暂无此地点的照片' : 'No photo available for this place'}</Text></View>;
}
const styles = StyleSheet.create({ image: { width: '100%', height: 184, borderRadius: 12 }, placeholder: { width: '100%', height: 184, borderRadius: 12, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', gap: 8 }, emoji: { fontSize: 32 }, placeholderText: { color: colors.inkSecondary, fontSize: 13 } });
