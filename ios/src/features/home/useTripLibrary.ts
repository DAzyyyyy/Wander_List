import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import type { Trip } from '@/core/models';
import { supabase } from '@/core/supabase/client';
import { useAuth } from '@/features/auth/AuthProvider';
import { DEMO_TRIPS } from '@/features/demo/demoData';
import type { PhotoSource } from '@/features/itinerary/photo';
import { loadDestinationCover } from './destinationCover';

export type TripLibraryItem = {
  trip: Trip;
  photo: PhotoSource | null;
  favorite: boolean;
};

export function useTripLibrary() {
  const { isDemo } = useAuth();
  const [items, setItems] = useState<TripLibraryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadedOnce = useRef(false);

  const load = useCallback(async (mode: 'initial' | 'refresh' | 'silent') => {
    if (mode === 'refresh') setRefreshing(true);
    if (isDemo) {
      setItems(DEMO_TRIPS.map((trip) => ({ trip, photo: null, favorite: false })));
      setError(null);
      loadedOnce.current = true;
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const [tripsResult, favoritesResult] = await Promise.all([
        supabase.from('trips').select('*').order('start_date', { ascending: true }),
        supabase.from('trip_favorites').select('trip_id'),
      ]);
      if (tripsResult.error) throw tripsResult.error;
      if (favoritesResult.error) throw favoritesResult.error;
      const trips = (tripsResult.data ?? []) as Trip[];
      const favoriteIds = new Set((favoritesResult.data ?? []).map((row) => row.trip_id as string));
      const photos = await Promise.all(trips.map(loadDestinationCover));
      setItems(trips.map((trip, index) => ({
        trip,
        photo: photos[index],
        favorite: favoriteIds.has(trip.id),
      })));
      setError(null);
    } catch (loadError) {
      console.warn('load trip library failed', loadError);
      setError('行程加载失败，下拉重试');
    } finally {
      loadedOnce.current = true;
      setLoading(false);
      setRefreshing(false);
    }
  }, [isDemo]);

  useFocusEffect(useCallback(() => {
    void load(loadedOnce.current ? 'silent' : 'initial');
  }, [load]));

  const toggleFavorite = useCallback(async (tripId: string) => {
    const current = items.find((item) => item.trip.id === tripId)?.favorite ?? false;
    setItems((value) => value.map((item) => (
      item.trip.id === tripId ? { ...item, favorite: !current } : item
    )));
    if (isDemo) return; // 演示模式下收藏只在本地生效，不落库
    const { data } = await supabase.auth.getSession();
    const userId = data.session?.user.id;
    if (!userId) throw new Error('not signed in');
    const result = current
      ? await supabase.from('trip_favorites').delete().eq('trip_id', tripId).eq('user_id', userId)
      : await supabase.from('trip_favorites').insert({ trip_id: tripId, user_id: userId });
    if (result.error) {
      setItems((value) => value.map((item) => (
        item.trip.id === tripId ? { ...item, favorite: current } : item
      )));
      throw result.error;
    }
  }, [items, isDemo]);

  const removeLocal = useCallback((tripId: string) => {
    setItems((value) => value.filter((item) => item.trip.id !== tripId));
  }, []);

  return {
    items,
    loading,
    refreshing,
    error,
    refresh: () => load('refresh'),
    toggleFavorite,
    removeLocal,
  };
}
