// Home 只显示「最新的一个行程」：未结束的 trip 里最近创建的那个，
// 连带它当前行程的第一个景点（kind=poi），用来做卡片封面。读操作直接走 Supabase。
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { config } from '@/core/config';
import type { ItineraryItem, Trip } from '@/core/models';
import { supabase } from '@/core/supabase/client';
import { poiPhotoSource, type PhotoSource } from '@/features/itinerary/photo';

const ACTIVE_STATUSES: Trip['status'][] = ['draft', 'planned', 'ongoing'];

export function useLatestTrip() {
  const [trip, setTrip] = useState<Trip | null>(null);
  const [photo, setPhoto] = useState<PhotoSource | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadedOnce = useRef(false);

  const load = useCallback(async (mode: 'initial' | 'refresh' | 'silent') => {
    if (mode === 'refresh') setRefreshing(true);
    const { data, error: err } = await supabase
      .from('trips')
      .select('*')
      .in('status', ACTIVE_STATUSES)
      .order('created_at', { ascending: false })
      .limit(1);
    if (err) {
      setError('行程加载失败，下拉重试');
      console.warn('load latest trip failed', err);
    } else {
      setError(null);
      const latest = ((data ?? []) as Trip[])[0] ?? null;
      setTrip(latest);
      setPhoto(latest ? await loadCover(latest) : null);
    }
    loadedOnce.current = true;
    setLoading(false);
    setRefreshing(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load(loadedOnce.current ? 'silent' : 'initial');
    }, [load]),
  );

  const refresh = useCallback(() => load('refresh'), [load]);
  return { trip, photo, loading, refreshing, error, refresh };
}

/** 封面失败不影响首页：任何一步出错都退回 null（卡片显示占位） */
async function loadCover(trip: Trip): Promise<PhotoSource | null> {
  try {
    const { data: itin } = await supabase
      .from('itineraries')
      .select('id')
      .eq('trip_id', trip.id)
      .eq('is_active', true)
      .order('version', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!itin) return null;
    const { data: items } = await supabase
      .from('itinerary_items')
      .select('*')
      .eq('itinerary_id', itin.id)
      .eq('kind', 'poi')
      .not('poi_id', 'is', null)
      .order('day_index')
      .order('sort_order')
      .limit(1);
    const first = ((items ?? []) as ItineraryItem[])[0];
    if (!first) return null;
    const { data: session } = await supabase.auth.getSession();
    return poiPhotoSource(first, trip.market, session.session?.access_token, config.apiBaseUrl);
  } catch (e) {
    console.warn('load trip cover failed', e);
    return null;
  }
}
