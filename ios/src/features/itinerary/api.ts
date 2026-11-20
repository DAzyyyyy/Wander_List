// 读行程：直接走 Supabase SDK（读操作不经过 FastAPI，见 docs/design/backend/api.md），RLS 保证只有成员能读。
import type { Itinerary, ItineraryItem, Trip } from '@/core/models';
import { supabase } from '@/core/supabase/client';
import { cacheStorage } from './cacheStorage';
import { loadWithCache, type LoadResult } from './offlineCache';

export type TripHeader = Pick<
  Trip,
  'title' | 'owner_id' | 'market' | 'base_hotel_name' | 'base_lat' | 'base_lng' | 'destination_city' | 'start_date' | 'end_date' | 'party_size' | 'budget_cents' | 'intercity_transport_cents' | 'intercity_transport_source' | 'lodging_budget_cents' | 'lodging_budget_source'
>;

export type LoadedItinerary = {
  trip: TripHeader;
  itinerary: Itinerary | null; // null = 这个 trip 还没生成过行程
  items: ItineraryItem[];
};

/** 读 trip + 当前生效的行程（is_active）+ 全部 item；网络失败时回退到上次缓存（Task 3.9） */
export function loadItinerary(tripId: string): Promise<LoadResult> {
  return loadWithCache(cacheStorage, tripId, () => fetchItinerary(tripId));
}

async function fetchItinerary(tripId: string): Promise<LoadedItinerary> {
  const [tripRes, itinRes] = await Promise.all([
    supabase.from('trips').select('title,owner_id,market,base_hotel_name,base_lat,base_lng,destination_city,start_date,end_date,party_size,budget_cents,intercity_transport_cents,intercity_transport_source,lodging_budget_cents,lodging_budget_source').eq('id', tripId).single(),
    supabase
      .from('itineraries')
      .select('*')
      .eq('trip_id', tripId)
      .eq('is_active', true)
      .order('version', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (tripRes.error) throw tripRes.error;
  if (itinRes.error) throw itinRes.error;

  const itinerary = itinRes.data as Itinerary | null;
  if (!itinerary) return { trip: tripRes.data as TripHeader, itinerary: null, items: [] };

  const itemsRes = await supabase
    .from('itinerary_items')
    .select('*')
    .eq('itinerary_id', itinerary.id)
    .order('day_index')
    .order('sort_order');
  if (itemsRes.error) throw itemsRes.error;

  return { trip: tripRes.data as TripHeader, itinerary, items: itemsRes.data as ItineraryItem[] };
}
