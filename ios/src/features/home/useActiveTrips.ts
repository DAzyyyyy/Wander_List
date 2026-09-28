// Home 的「进行中的行程」：直接走 Supabase 读（RLS trips_read 只返回自己是成员的 trip），
// 读操作不经过后端，见 docs/design/backend/api.md 开头。
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import type { Trip } from '@/core/models';
import { supabase } from '@/core/supabase/client';

/** 还没结束的 trip；settled / archived 不在首页显示 */
const ACTIVE_STATUSES: Trip['status'][] = ['draft', 'planned', 'ongoing'];

export function useActiveTrips() {
  const [trips, setTrips] = useState<Trip[]>([]);
  const [loading, setLoading] = useState(true); // 首次加载
  const [refreshing, setRefreshing] = useState(false); // 下拉刷新
  const [error, setError] = useState<string | null>(null);
  const loadedOnce = useRef(false);

  const load = useCallback(async (mode: 'initial' | 'refresh' | 'silent') => {
    if (mode === 'refresh') setRefreshing(true);
    const { data, error: err } = await supabase
      .from('trips')
      .select('*')
      .in('status', ACTIVE_STATUSES)
      .order('start_date', { ascending: true });
    if (err) {
      setError('行程加载失败，下拉重试');
      console.warn('load trips failed', err);
    } else {
      setError(null);
      setTrips((data ?? []) as Trip[]);
    }
    loadedOnce.current = true;
    setLoading(false);
    setRefreshing(false);
  }, []);

  // 每次回到首页都静默刷新一次（比如从建 trip 页回来），首次进入显示加载态
  useFocusEffect(
    useCallback(() => {
      load(loadedOnce.current ? 'silent' : 'initial');
    }, [load]),
  );

  const refresh = useCallback(() => load('refresh'), [load]);

  return { trips, loading, refreshing, error, refresh };
}
