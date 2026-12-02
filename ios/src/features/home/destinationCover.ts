import { config } from '@/core/config';
import type { Trip } from '@/core/models';
import { supabase } from '@/core/supabase/client';
import { poiPhotoSource, type PhotoSource } from '@/features/itinerary/photo';
import { fetchRankings } from '@/features/rankings/api';

const cache = new Map<string, PhotoSource | null>();

/** Use the destination's top-ranked landmark, never Day 1's first itinerary item. */
export async function loadDestinationCover(trip: Pick<Trip, 'id' | 'destination_city' | 'market'>): Promise<PhotoSource | null> {
  if (cache.has(trip.id)) return cache.get(trip.id) ?? null;
  try {
    const landmarks = await fetchRankings({
      city: trip.destination_city,
      market: trip.market,
      type: 'attraction',
      limit: 1,
    });
    const landmark = landmarks[0];
    if (!landmark) return null;
    const { data } = await supabase.auth.getSession();
    const photo = poiPhotoSource(
      { kind: 'poi', poi_id: landmark.poi_id },
      trip.market,
      data.session?.access_token,
      config.apiBaseUrl,
    );
    cache.set(trip.id, photo);
    return photo;
  } catch (error) {
    console.warn('load destination landmark failed', error);
    // Do not cache transient Provider/network failures. Pull-to-refresh or returning
    // to Home should retry instead of keeping only the fallback illustration for the session.
    return null;
  }
}
