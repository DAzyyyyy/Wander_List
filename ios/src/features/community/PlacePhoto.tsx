import { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Text } from '@/core/i18n/native';
import { colors } from '@/core/design-system';
import { config } from '@/core/config';
import { api } from '@/core/network/apiClient';
import type { RankedPoi } from '@/core/models';
import { supabase } from '@/core/supabase/client';
import { poiPhotoSource, type PhotoSource } from '@/features/itinerary/photo';
import { fetchRankings } from '@/features/rankings/api';

const requests = new Map<string, Promise<RankedPoi[]>>();
function rankings(city: string) {
  let pending = requests.get(city);
  if (!pending) {
    pending = fetchRankings({ city, market: 'domestic', type: 'attraction', limit: 25 }).catch(() => { requests.delete(city); return []; });
    requests.set(city, pending);
  }
  return pending;
}
const aliases: Record<string, string[]> = { '断桥': ['断桥残雪'], '曲院风荷': ['曲院风荷景区'], '湖滨夜景': ['湖滨步行街'], '建设路': ['建设路小吃街'], '熊猫基地': ['成都大熊猫繁育研究基地'] };
const normalize = (value: string) => value.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');

/** Only use a provider image when the stop name exactly matches a ranked place. */
export function PlacePhoto({ city, name, nameEn, language }: { city: string; name: string; nameEn: string; language: 'zh' | 'en' }) {
  const [source, setSource] = useState<PhotoSource | null>(null);
  useEffect(() => {
    let active = true;
    setSource(null);
    void (async () => {
      const wanted = [name, nameEn, ...(aliases[name] ?? [])].map(normalize).filter(Boolean);
      const matches = (item: RankedPoi) => [item.name, item.name_en ?? ''].some((label) => label && wanted.includes(normalize(label)));
      const [places, { data }] = await Promise.all([rankings(city), supabase.auth.getSession()]);
      let place = places.find(matches);
      if (!place) {
        try {
          const result = await api.get<{ items: RankedPoi[] }>('/api/community/place-search', { baseUrl: config.agentBaseUrl, query: { city, keyword: aliases[name]?.[0] ?? name } });
          place = result.items.find(matches);
        } catch { /* Older servers and network errors fall back to the placeholder. */ }
      }
      if (active && place) setSource(poiPhotoSource({ kind: 'poi', poi_id: place.poi_id }, 'domestic', data.session?.access_token, config.apiBaseUrl, 720));
    })().catch(() => { if (active) setSource(null); });
    return () => { active = false; };
  }, [city, name, nameEn]);
  return source ? <Image source={source} style={styles.image} resizeMode="cover" onError={() => setSource(null)} accessibilityLabel={language === 'zh' ? name : nameEn} /> : <View style={styles.placeholder}><Text style={styles.emoji}>📍</Text><Text style={styles.placeholderText}>{language === 'zh' ? '暂无此地点的照片' : 'No photo available for this place'}</Text></View>;
}
const styles = StyleSheet.create({ image: { width: '100%', height: 184, borderRadius: 12 }, placeholder: { width: '100%', height: 184, borderRadius: 12, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', gap: 8 }, emoji: { fontSize: 32 }, placeholderText: { color: colors.inkSecondary, fontSize: 13 } });
