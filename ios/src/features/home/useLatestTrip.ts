// Home 优先显示按真实日期判断的进行中行程，其次显示最近的未来行程。
// 封面取目的地榜单第一名地标，不复用 Day 1 的第一个 POI。
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import type { Trip } from '@/core/models';
import { supabase } from '@/core/supabase/client';
import { useAuth } from '@/features/auth/AuthProvider';
import { DEMO_TRIP } from '@/features/demo/demoData';
import type { PhotoSource } from '@/features/itinerary/photo';
import { loadDestinationCover } from './destinationCover';
import { localDateKey, tripPeriod } from './tripTimeline';

const ACTIVE_STATUSES: Trip['status'][] = ['draft', 'planned', 'ongoing'];

export function useLatestTrip() {
  const { isDemo } = useAuth();
  const [trip, setTrip] = useState<Trip | null>(null);
  const [photo, setPhoto] = useState<PhotoSource | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadedOnce = useRef(false);

  const load = useCallback(async (mode: 'initial' | 'refresh' | 'silent') => {
    if (mode === 'refresh') setRefreshing(true);
    if (isDemo) {
      setError(null);
      setTrip(DEMO_TRIP);
      setPhoto(null);
      loadedOnce.current = true;
      setLoading(false);
      setRefreshing(false);
      return;
    }
    const today = localDateKey();
    const { data, error: err } = await supabase
      .from('trips')
      .select('*')
      .in('status', ACTIVE_STATUSES)
      .gte('end_date', today)
      .order('start_date', { ascending: true });
    if (err) {
      setError('行程加载失败，下拉重试');
      console.warn('load latest trip failed', err);
    } else {
      setError(null);
      const candidates = (data ?? []) as Trip[];
      const latest = candidates.find((candidate) => tripPeriod(candidate, today) === 'ongoing')
        ?? candidates[0]
        ?? null;
      setTrip(latest);
      setPhoto(latest ? await loadDestinationCover(latest) : null);
    }
    loadedOnce.current = true;
    setLoading(false);
    setRefreshing(false);
  }, [isDemo]);

  useFocusEffect(
    useCallback(() => {
      load(loadedOnce.current ? 'silent' : 'initial');
    }, [load]),
  );

  const refresh = useCallback(() => load('refresh'), [load]);
  return { trip, photo, loading, refreshing, error, refresh };
}
